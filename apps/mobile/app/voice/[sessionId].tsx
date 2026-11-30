import React from 'react';
import { useLocalSearchParams } from 'expo-router';
import { VoiceExperienceView } from '@/src/components/voice/VoiceExperienceView';

export default function VoiceSessionRoomScreen() {
  const { sessionId } = useLocalSearchParams<{ sessionId: string }>();
  return <VoiceExperienceView routeSessionId={sessionId} showBackButton />;
}
