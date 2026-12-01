import { Stack } from 'expo-router';

export default function ChallengeLayout() {
  return (
    <Stack screenOptions={{ headerBackButtonDisplayMode: 'minimal' }}>
      <Stack.Screen name="index" options={{ title: 'Wyzwania' }} />
      <Stack.Screen name="form" options={{ title: 'Wyzwanie' }} />
      <Stack.Screen name="[id]" options={{ title: 'Wyzwanie' }} />
    </Stack>
  );
}
