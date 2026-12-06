import React from 'react';
import { ActivityIndicator, View } from 'react-native';
import { NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';

import { AuthProvider, useAuth } from './src/context/AuthContext';
import HomeScreen from './src/screens/HomeScreen';
import SearchScreen from './src/screens/SearchScreen';
import BoothsScreen from './src/screens/BoothsScreen';
import PartVotersScreen from './src/screens/PartVotersScreen';
import SurnameListScreen from './src/screens/SurnameListScreen';
import AgeListScreen from './src/screens/AgeListScreen';
import VillageListScreen from './src/screens/VillageListScreen';
import VoterDetailsScreen from './src/screens/VoterDetailsScreen';
import SyncScreen from './src/screens/SyncScreen';
import AnalyticsScreen from './src/screens/AnalyticsScreen';
import PrintDemoScreen from './src/screens/PrintDemoScreen';
import LoginScreen from './src/screens/LoginScreen';

const Stack = createNativeStackNavigator();

function RootNavigator() {
  const { loading } = useAuth();

  if (loading) {
    return (
      <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: '#ffffff' }}>
        <ActivityIndicator size="large" color="#2563eb" />
      </View>
    );
  }

  return (
    <Stack.Navigator
      initialRouteName="Home"
      screenOptions={{
        headerStyle: { backgroundColor: '#ffffff' },
        headerTintColor: '#0f172a',
        headerTitleStyle: { fontWeight: '700' },
        headerShadowVisible: true,
      }}
    >
      <Stack.Screen name="Home" component={HomeScreen} options={{ headerShown: false }} />
      <Stack.Screen name="Search" component={SearchScreen} options={{ title: 'मतदाता सूची (Voter List)' }} />
      <Stack.Screen name="Booths" component={BoothsScreen} options={{ title: 'बूथ अनुसार सूची' }} />
      <Stack.Screen name="PartVoters" component={PartVotersScreen} options={{ title: 'भाग / बूथ मतदाता' }} />
      <Stack.Screen name="SurnameList" component={SurnameListScreen} options={{ title: 'उपनाम अनुसार सूची' }} />
      <Stack.Screen name="AgeList" component={AgeListScreen} options={{ title: 'आयु अनुसार सूची' }} />
      <Stack.Screen name="VillageList" component={VillageListScreen} options={{ title: 'गाँव / घर सूची' }} />
      <Stack.Screen name="Analytics" component={AnalyticsScreen} options={{ title: 'बूथ अनुसार आयु सूची' }} />
      <Stack.Screen name="VoterDetails" component={VoterDetailsScreen} options={{ title: 'मतदाता विवरण' }} />
      <Stack.Screen name="Sync" component={SyncScreen} options={{ title: 'Central Sync' }} />
      <Stack.Screen name="PrintDemo" component={PrintDemoScreen} options={{ title: 'Print Demo' }} />
      <Stack.Screen name="Login" component={LoginScreen} options={{ title: 'Staff Connection & Server URL' }} />
    </Stack.Navigator>
  );
}

export default function App() {
  return (
    <SafeAreaProvider>
      <AuthProvider>
        <NavigationContainer>
          <StatusBar style="dark" />
          <RootNavigator />
        </NavigationContainer>
      </AuthProvider>
    </SafeAreaProvider>
  );
}
