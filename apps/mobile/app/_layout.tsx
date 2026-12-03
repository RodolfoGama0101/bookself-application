import '../global.css';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { BookselfProvider } from '../src/lib/bookself-context';
import { MobileThemeProvider, useMobileTheme } from '../src/lib/theme-provider';

function ThemedRoot() {
  const { resolvedTheme, colors } = useMobileTheme();

  return (
    <>
      <StatusBar style={resolvedTheme === 'dark' ? 'light' : 'dark'} />
      <Stack
        screenOptions={{
          headerShown: false,
          contentStyle: { backgroundColor: colors.background },
        }}
      />
    </>
  );
}

export default function RootLayout() {
  return (
    <MobileThemeProvider>
      <BookselfProvider>
        <ThemedRoot />
      </BookselfProvider>
    </MobileThemeProvider>
  );
}
