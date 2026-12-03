import '../global.css';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { BookselfProvider } from '../src/lib/bookself-context';

export default function RootLayout() {
  return (
    <BookselfProvider>
      <StatusBar style="dark" />
      <Stack screenOptions={{ headerShown: false }} />
    </BookselfProvider>
  );
}
