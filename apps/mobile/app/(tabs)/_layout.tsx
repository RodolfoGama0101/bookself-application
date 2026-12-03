import { Tabs } from 'expo-router';

export default function TabsLayout() {
  return (
    <Tabs
      screenOptions={{
        headerStyle: { backgroundColor: '#FAF7F2' },
        headerTintColor: '#241D17',
        tabBarStyle: { backgroundColor: '#FAF7F2', borderTopColor: '#E5DDD0' },
        tabBarActiveTintColor: '#8C4320',
        tabBarInactiveTintColor: '#7A6C5D',
      }}
    >
      <Tabs.Screen name="index" options={{ title: 'Início' }} />
      <Tabs.Screen name="bible" options={{ title: 'Bíblia' }} />
      <Tabs.Screen name="books" options={{ title: 'Livros' }} />
      <Tabs.Screen name="media" options={{ title: 'Mídias' }} />
    </Tabs>
  );
}
