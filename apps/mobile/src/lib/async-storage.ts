import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  type AsyncKeyValueStorage,
  createMobilePersistence,
  createWebLocalAsyncStorage,
} from './storage';

const nativeOrWebStorage: AsyncKeyValueStorage = {
  async getItem(key) {
    try {
      return await AsyncStorage.getItem(key);
    } catch {
      return createWebLocalAsyncStorage().getItem(key);
    }
  },
  async setItem(key, value) {
    try {
      await AsyncStorage.setItem(key, value);
    } catch {
      await createWebLocalAsyncStorage().setItem(key, value);
    }
  },
  async removeItem(key) {
    try {
      await AsyncStorage.removeItem(key);
    } catch {
      await createWebLocalAsyncStorage().removeItem(key);
    }
  },
};

export const mobilePersistence = createMobilePersistence(nativeOrWebStorage);
