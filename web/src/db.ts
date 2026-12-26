// ========================================================
// ADAPTADOR DE BANCO DE DADOS (APPWRITE)
// Todas as operações de banco são executadas no Appwrite
// Endpoint: https://appwrite.agenc-ia.net/v1
// Database: 6afc48a8003363fd02db
// ========================================================

import { appwriteDatabases, APPWRITE_DATABASE_ID, APPWRITE_COLLECTIONS, getAppwriteConfig, saveAppwriteConfig } from './appwrite';
import { ID, Query } from 'appwrite';

export const getDbCredentials = () => {
  const cfg = getAppwriteConfig();
  return {
    url: cfg.endpoint,
    key: cfg.projectId,
    isConfigured: true
  };
};

export const saveDbCredentials = async (url: string, key: string) => {
  saveAppwriteConfig(url || 'https://appwrite.agenc-ia.net/v1', key || '6afc487f000271f31bd1', APPWRITE_DATABASE_ID);
};

export const initGlobalDbConfig = async (): Promise<boolean> => {
  return true;
};

// Builder que recebe chamadas no formato from/select/insert/update/delete e as executa no Appwrite
type Op = 'select' | 'insert' | 'upsert' | 'update' | 'delete';

const COLLECTION_MAP: Record<string, string> = {
  profiles: APPWRITE_COLLECTIONS.PROFILES,
  clients: APPWRITE_COLLECTIONS.CLIENTS,
  drivers: APPWRITE_COLLECTIONS.DRIVERS,
  rides: APPWRITE_COLLECTIONS.RIDES,
  system_settings: APPWRITE_COLLECTIONS.APP_SETTINGS,
  wallets: APPWRITE_COLLECTIONS.WALLETS
};

const mapField = (field: string) => (field === 'id' ? '$id' : field);

const parseValue = (raw: string): any => {
  if (raw === 'true') return true;
  if (raw === 'false') return false;
  return raw;
};

// Converte o filtro em texto do tipo "user_id.eq.1,id.eq.1" em consultas do Appwrite
const parseOrString = (str: string): string[] => {
  const parts = str.split(/,(?![^()]*\))/).map(p => p.trim()).filter(Boolean);
  const queries: string[] = [];
  for (const part of parts) {
    const m = part.match(/^([\w$]+)\.(eq|neq|gt|gte|lt|lte|is|ilike|like)\.(.*)$/);
    if (!m) continue;
    const field = mapField(m[1]);
    const value = parseValue(m[3]);
    switch (m[2]) {
      case 'eq': queries.push(Query.equal(field, value)); break;
      case 'neq': queries.push(Query.notEqual(field, value)); break;
      case 'gt': queries.push(Query.greaterThan(field, value)); break;
      case 'gte': queries.push(Query.greaterThanEqual(field, value)); break;
      case 'lt': queries.push(Query.lessThan(field, value)); break;
      case 'lte': queries.push(Query.lessThanEqual(field, value)); break;
      case 'is': queries.push(value === 'null' ? Query.isNull(field) : Query.equal(field, value)); break;
      default: queries.push(Query.equal(field, String(value).toLowerCase()));
    }
  }
  return queries;
};

class AppwriteQueryBuilder {
  private col: string;
  private op: Op = 'select';
  private ignoreDup = false;
  private filters: string[] = [];
  private orders: string[] = [];
  private limitCount: number | null = null;
  private offsetCount = 0;
  private payload: any = null;
  private wantCount = false;
  private headOnly = false;
  private singleMode: 'none' | 'single' | 'maybe' = 'none';

  constructor(col: string) {
    this.col = col;
  }

  select(_fields?: string, opts?: { count?: string; head?: boolean }) {
    if (opts?.count) this.wantCount = true;
    if (opts?.head) this.headOnly = true;
    return this;
  }

  eq(field: string, value: any) {
    this.filters.push(Query.equal(mapField(field), typeof value === 'boolean' ? value : String(value)));
    return this;
  }

  neq(field: string, value: any) {
    this.filters.push(Query.notEqual(mapField(field), typeof value === 'boolean' ? value : String(value)));
    return this;
  }

  gt(field: string, value: any) { this.filters.push(Query.greaterThan(mapField(field), value)); return this; }
  gte(field: string, value: any) { this.filters.push(Query.greaterThanEqual(mapField(field), value)); return this; }
  lt(field: string, value: any) { this.filters.push(Query.lessThan(mapField(field), value)); return this; }
  lte(field: string, value: any) { this.filters.push(Query.lessThanEqual(mapField(field), value)); return this; }

  in(field: string, values: any[]) {
    this.filters.push(Query.equal(mapField(field), (values || []).map(v => (typeof v === 'boolean' ? v : String(v)))));
    return this;
  }

  is(field: string, value: any) {
    this.filters.push(value === null ? Query.isNull(mapField(field)) : Query.equal(mapField(field), value));
    return this;
  }

  ilike(field: string, value: any) {
    const v = String(value).trim();
    const variants = Array.from(new Set([v, v.toLowerCase()]));
    this.filters.push(Query.equal(mapField(field), variants));
    return this;
  }

  like(field: string, value: any) {
    return this.ilike(field, String(value).replace(/%/g, ''));
  }

  or(queryStr: string) {
    const parsed = parseOrString(queryStr);
    if (parsed.length === 1) this.filters.push(parsed[0]);
    else if (parsed.length > 1) this.filters.push(Query.or(parsed));
    return this;
  }

  order(field: string, opts?: { ascending?: boolean }) {
    const f = field === 'created_at' ? '$createdAt' : field === 'updated_at' ? '$updatedAt' : mapField(field);
    this.orders.push(opts?.ascending === false ? Query.orderDesc(f) : Query.orderAsc(f));
    return this;
  }

  limit(count: number) {
    this.limitCount = count;
    return this;
  }

  range(from: number, to: number) {
    this.offsetCount = from;
    this.limitCount = to - from + 1;
    return this;
  }

  insert(recordOrRecords: any) {
    this.op = 'insert';
    this.payload = recordOrRecords;
    return this;
  }

  upsert(recordOrRecords: any, opts?: any) {
    this.op = 'upsert';
    this.ignoreDup = Boolean(opts?.ignoreDuplicates);
    this.payload = recordOrRecords;
    return this;
  }

  update(updates: any) {
    this.op = 'update';
    this.payload = updates;
    return this;
  }

  delete() {
    this.op = 'delete';
    return this;
  }

  async maybeSingle() {
    this.singleMode = 'maybe';
    return this.execute();
  }

  async single() {
    this.singleMode = 'single';
    return this.execute();
  }

  then(resolve: any, reject?: any) {
    return this.execute().then(resolve, reject);
  }

  private resolveCollection(): string {
    return COLLECTION_MAP[this.col] || this.col;
  }

  private isSettings(): boolean {
    return this.resolveCollection() === APPWRITE_COLLECTIONS.APP_SETTINGS;
  }

  private toRow(d: any) {
    const row: any = {
      ...d,
      id: d.$id,
      created_at: d.$createdAt,
      updated_at: d.$updatedAt
    };
    if (this.isSettings()) {
      if (d.settings_key !== undefined) row.key = d.settings_key;
      if (d.settings_json !== undefined) {
        try { row.value = JSON.parse(d.settings_json); } catch { row.value = d.settings_json; }
      }
    }
    return row;
  }

  // Converte o registro do app em atributos aceitos pelo Appwrite
  private toPayload(rec: any) {
    const payload: any = {};
    for (const [k, v] of Object.entries(rec || {})) {
      if (k === 'id' || k === 'created_at' || k === 'updated_at' || v === undefined) continue;
      payload[k] = v !== null && typeof v === 'object' ? JSON.stringify(v) : v;
    }
    if (this.isSettings() && 'key' in payload) {
      payload.settings_key = payload.key;
      payload.settings_json = typeof rec.value === 'string' ? rec.value : JSON.stringify(rec.value ?? null);
      delete payload.key;
      delete payload.value;
    }
    return payload;
  }

  // Grava removendo atributos que a coleção não tem (o Appwrite recusa atributo desconhecido)
  private async writeDoc(kind: 'create' | 'update', docId: string, data: any) {
    const colId = this.resolveCollection();
    let body = { ...data };
    for (let i = 0; i < 40; i++) {
      try {
        if (kind === 'create') return await appwriteDatabases.createDocument(APPWRITE_DATABASE_ID, colId, docId, body);
        return await appwriteDatabases.updateDocument(APPWRITE_DATABASE_ID, colId, docId, body);
      } catch (e: any) {
        const m = String(e?.message || '').match(/Unknown attribute:\s*"([^"]+)"/i);
        if (m && m[1] in body) {
          delete body[m[1]];
          continue;
        }
        throw e;
      }
    }
    throw new Error('Registro com atributos demais não aceitos pela coleção');
  }

  private async findDocs(extra: string[] = []) {
    const colId = this.resolveCollection();
    const queries = [...this.filters, ...this.orders, ...extra];
    const limit = this.limitCount ?? 100;
    queries.push(Query.limit(limit));
    if (this.offsetCount) queries.push(Query.offset(this.offsetCount));
    return appwriteDatabases.listDocuments(APPWRITE_DATABASE_ID, colId, queries);
  }

  private finish(rows: any[], count: number | null) {
    if (this.singleMode !== 'none') {
      if (rows.length > 0) return { data: rows[0], count, error: null };
      if (this.singleMode === 'single') {
        return { data: null, count, error: { message: 'Nenhum registro encontrado', code: 'PGRST116' } };
      }
      return { data: null, count, error: null };
    }
    return { data: rows, count, error: null };
  }

  private async execute(): Promise<any> {
    const colId = this.resolveCollection();
    try {
      if (this.op === 'select') {
        const res = await this.findDocs(this.headOnly ? [Query.limit(1)] : []);
        const rows = this.headOnly ? [] : res.documents.map((d: any) => this.toRow(d));
        return this.finish(rows, this.wantCount ? res.total : null);
      }

      if (this.op === 'insert' || this.op === 'upsert') {
        const records = Array.isArray(this.payload) ? this.payload : [this.payload];
        const saved: any[] = [];
        for (const rec of records) {
          const id = rec.id ? String(rec.id) : ID.unique();
          const data = this.toPayload(rec);
          let doc: any;
          if (this.op === 'upsert' && this.ignoreDup) {
            // ignoreDuplicates: só cria se ainda não existir; nunca sobrescreve o que já está salvo
            try {
              doc = await appwriteDatabases.getDocument(APPWRITE_DATABASE_ID, colId, id);
            } catch (e: any) {
              if (e?.code === 404 || /could not be found|not found/i.test(String(e?.message))) {
                doc = await this.writeDoc('create', id, data);
              } else throw e;
            }
          } else if (this.op === 'upsert') {
            try {
              doc = await this.writeDoc('update', id, data);
            } catch (e: any) {
              if (e?.code === 404 || /could not be found|not found/i.test(String(e?.message))) {
                doc = await this.writeDoc('create', id, data);
              } else throw e;
            }
          } else {
            doc = await this.writeDoc('create', id, data);
          }
          saved.push(this.toRow(doc));
        }
        return this.finish(saved, null);
      }

      if (this.op === 'update') {
        const found = await this.findDocs();
        const data = this.toPayload(this.payload);
        const saved: any[] = [];
        for (const d of found.documents) {
          const doc = await this.writeDoc('update', d.$id, data);
          saved.push(this.toRow(doc));
        }
        return this.finish(saved, null);
      }

      // delete
      const found = await this.findDocs();
      for (const d of found.documents) {
        await appwriteDatabases.deleteDocument(APPWRITE_DATABASE_ID, colId, d.$id);
      }
      return this.finish([], null);
    } catch (e: any) {
      console.warn(`[AppwriteAdapter] Erro (${this.op}) em ${this.col}:`, e);
      return { data: this.singleMode === 'none' && this.op === 'select' ? [] : null, count: null, error: { message: e?.message || String(e), code: e?.code } };
    }
  }
}

// Cliente adaptador compatível
class AppwriteAdapter {
  from(tableName: string) {
    return new AppwriteQueryBuilder(tableName);
  }

  channel(_name: string) {
    // Tempo real não está ativo neste adaptador: devolve um objeto encadeável (on/subscribe/unsubscribe)
    const chain: any = {
      on: (..._args: any[]) => chain,
      subscribe: (..._args: any[]) => chain,
      unsubscribe: () => Promise.resolve('ok')
    };
    return chain;
  }

  removeChannel(_channel: any) {}
}

const adapterInstance = new AppwriteAdapter();

export const getDb = (): any => {
  return adapterInstance;
};
