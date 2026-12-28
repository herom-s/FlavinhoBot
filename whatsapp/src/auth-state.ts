/**
 * Credenciais do Baileys guardadas no storage do Durable Object, para a sessão sobreviver entre
 * uma conexão e outra. Adaptado do WhatsFlare (MIT), veja scripts/THIRD_PARTY.md.
 *
 * Valores grandes (estado do Signal) passam do limite de 128 KiB por valor do storage, então são
 * quebrados em pedaços de até 60 KB.
 */
import {
  BufferJSON,
  initAuthCreds,
  type AuthenticationCreds,
  type AuthenticationState,
  type SignalDataTypeMap,
  type SignalKeyStore,
} from "@whiskeysockets/baileys";

const PREFIX = "auth:";
const CHUNK_SIZE = 60_000;

interface Meta {
  v?: string;
  c?: number;
}

export class DurableObjectAuthState {
  private state?: AuthenticationState;
  /** Serializa as transações (a geração de pre-keys faz ler-modificar-escrever). */
  private chain: Promise<unknown> = Promise.resolve();

  constructor(private readonly storage: DurableObjectStorage) {}

  async get(): Promise<AuthenticationState> {
    if (this.state) return this.state;
    const creds =
      ((await this.read("creds")) as AuthenticationCreds | undefined) ?? initAuthCreds();
    const keys = {
      get: async (type: keyof SignalDataTypeMap, ids: string[]) => {
        const out: Record<string, unknown> = {};
        for (const id of ids) {
          const value = await this.read(`key:${type}:${id}`);
          if (value !== undefined) out[id] = value;
        }
        return out;
      },
      set: async (data: Record<string, Record<string, unknown>>) => {
        for (const [type, values] of Object.entries(data)) {
          for (const [id, value] of Object.entries(values)) {
            if (value == null) await this.remove(`key:${type}:${id}`);
            else await this.write(`key:${type}:${id}`, value);
          }
        }
      },
      transaction: <T>(fn: () => Promise<T>) => this.exclusive(fn),
    } as unknown as SignalKeyStore;
    this.state = { creds, keys };
    return this.state;
  }

  async persistCreds(): Promise<void> {
    if (this.state) await this.write("creds", this.state.creds);
  }

  async hasCreds(): Promise<boolean> {
    const creds = (await this.read("creds")) as AuthenticationCreds | undefined;
    return Boolean(creds?.registered || creds?.me);
  }

  async clear(): Promise<void> {
    const keys = await this.storage.list({ prefix: PREFIX });
    if (keys.size > 0) await this.storage.delete([...keys.keys()]);
    this.state = undefined;
  }

  private async read(key: string): Promise<unknown> {
    const meta = await this.storage.get<Meta>(`${PREFIX}${key}`);
    if (!meta) return undefined;
    if (meta.v !== undefined) return JSON.parse(meta.v, BufferJSON.reviver);
    const chunkKeys = Array.from({ length: meta.c ?? 0 }, (_, i) => `${PREFIX}${key}:${i}`);
    const chunks = await this.storage.get<string>(chunkKeys);
    return JSON.parse(chunkKeys.map((k) => chunks.get(k) ?? "").join(""), BufferJSON.reviver);
  }

  private async write(key: string, value: unknown): Promise<void> {
    const text = JSON.stringify(value, BufferJSON.replacer);
    if (new TextEncoder().encode(text).byteLength <= CHUNK_SIZE) {
      await this.storage.put(`${PREFIX}${key}`, { v: text } satisfies Meta);
      return;
    }
    const entries: Record<string, unknown> = {};
    let count = 0;
    for (let offset = 0; offset < text.length; offset += CHUNK_SIZE, count++) {
      entries[`${PREFIX}${key}:${count}`] = text.slice(offset, offset + CHUNK_SIZE);
    }
    entries[`${PREFIX}${key}`] = { c: count } satisfies Meta;
    await this.storage.put(entries);
  }

  private async remove(key: string): Promise<void> {
    // Só a chave exata e os pedaços dela ("<key>:0", "<key>:1"...): um prefixo solto apagaria
    // também ids que começam igual (ex.: "1" e "10").
    const chunks = await this.storage.list({ prefix: `${PREFIX}${key}:` });
    await this.storage.delete([`${PREFIX}${key}`, ...chunks.keys()]);
  }

  private exclusive<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.chain.then(fn, fn);
    this.chain = run.catch(() => undefined);
    return run;
  }
}
