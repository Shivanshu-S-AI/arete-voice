import AsyncStorage from '@react-native-async-storage/async-storage';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';
import { getMobilePublicEnv } from '@/src/lib/env';

const CHUNK_SIZE = 1800;

async function readChunkedSecureItem(key: string): Promise<string | null> {
  const countRaw = await SecureStore.getItemAsync(`${key}__chunks`);
  if (countRaw) {
    const count = Number.parseInt(countRaw, 10);
    if (Number.isFinite(count) && count > 0) {
      const parts: string[] = [];
      for (let i = 0; i < count; i += 1) {
        const part = await SecureStore.getItemAsync(`${key}__chunk_${i}`);
        if (part === null) return null;
        parts.push(part);
      }
      return parts.join('');
    }
  }
  return SecureStore.getItemAsync(key);
}

async function clearChunkedSecureItem(key: string): Promise<void> {
  const countRaw = await SecureStore.getItemAsync(`${key}__chunks`);
  if (countRaw) {
    const count = Number.parseInt(countRaw, 10);
    if (Number.isFinite(count) && count > 0) {
      await Promise.all(
        Array.from({ length: count }, (_, idx) =>
          SecureStore.deleteItemAsync(`${key}__chunk_${idx}`)
        )
      );
    }
    await SecureStore.deleteItemAsync(`${key}__chunks`);
  }
  await SecureStore.deleteItemAsync(key);
}

async function writeChunkedSecureItem(key: string, value: string): Promise<void> {
  await clearChunkedSecureItem(key);
  if (value.length <= CHUNK_SIZE) {
    await SecureStore.setItemAsync(key, value);
    return;
  }
  const chunks: string[] = [];
  for (let i = 0; i < value.length; i += CHUNK_SIZE) {
    chunks.push(value.slice(i, i + CHUNK_SIZE));
  }
  await Promise.all(
    chunks.map((chunk, idx) => SecureStore.setItemAsync(`${key}__chunk_${idx}`, chunk))
  );
  await SecureStore.setItemAsync(`${key}__chunks`, String(chunks.length));
}

export const DEV_TOKEN_STORAGE_KEY = 'arete_dev_token';

export const mobileAuthStorage = {
  getItem: async (key: string): Promise<string | null> => {
    if (Platform.OS === 'web') {
      if (typeof window === 'undefined') return null;
      return window.localStorage.getItem(key);
    }
    try {
      return await readChunkedSecureItem(key);
    } catch {
      return AsyncStorage.getItem(key);
    }
  },
  setItem: async (key: string, value: string): Promise<void> => {
    if (Platform.OS === 'web') {
      if (typeof window === 'undefined') return;
      window.localStorage.setItem(key, value);
      return;
    }
    try {
      await writeChunkedSecureItem(key, value);
    } catch {
      await AsyncStorage.setItem(key, value);
    }
  },
  removeItem: async (key: string): Promise<void> => {
    if (Platform.OS === 'web') {
      if (typeof window === 'undefined') return;
      window.localStorage.removeItem(key);
      return;
    }
    try {
      await clearChunkedSecureItem(key);
    } catch {
      await AsyncStorage.removeItem(key);
    }
  },
};

let client: SupabaseClient | null = null;

export function getSupabaseMobileClient(): SupabaseClient | null {
  const env = getMobilePublicEnv();
  if (!env.supabaseConfigured) {
    return null;
  }
  if (!client) {
    client = createClient(env.supabaseUrl, env.supabaseAnonKey, {
      auth: {
        storage: mobileAuthStorage,
        autoRefreshToken: true,
        persistSession: true,
        detectSessionInUrl: Platform.OS === 'web',
      },
    });
  }
  return client;
}
