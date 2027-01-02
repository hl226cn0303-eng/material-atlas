import { StatusBar } from "expo-status-bar";
import React, { useRef, useState } from "react";
import { ActivityIndicator, Pressable, SafeAreaView, StyleSheet, Text, View } from "react-native";
import { WebView } from "react-native-webview";

const APP_URL = (process.env.EXPO_PUBLIC_APP_URL || "").trim();

export default function App() {
  const webRef = useRef(null);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(Boolean(APP_URL));
  const validUrl = /^https:\/\//i.test(APP_URL) && !/example\.(com|invalid)/i.test(APP_URL);
  const retry = () => { setError(null); setLoading(true); webRef.current?.reload(); };
  if (!validUrl) {
    return (<SafeAreaView style={styles.screen}><StatusBar style="dark" /><View style={styles.center}><Text style={styles.title}>Material Atlas</Text><Text style={styles.subtitle}>The public HTTPS address is not configured for this build.</Text><Text style={styles.hint}>Set EXPO_PUBLIC_APP_URL to the deployed service, then rebuild.</Text></View></SafeAreaView>);
  }
  return (
    <SafeAreaView style={styles.screen}>
      <StatusBar style="dark" />
      <View style={styles.webWrap}>
        <WebView ref={webRef} source={{ uri: APP_URL }} originWhitelist={["https://*"]} javaScriptEnabled domStorageEnabled sharedCookiesEnabled thirdPartyCookiesEnabled allowsBackForwardNavigationGestures allowsInlineMediaPlayback mediaCapturePermissionGrantType="grant" startInLoadingState onLoadEnd={() => setLoading(false)} onError={(event) => { setLoading(false); setError(event.nativeEvent?.description || "Unable to load the service."); }} onHttpError={(event) => { const status = event.nativeEvent?.statusCode; if (status >= 500) { setLoading(false); setError("Service temporarily unavailable (HTTP " + status + ")."); } }} renderError={() => (<View style={styles.center}><Text style={styles.title}>Connection interrupted</Text><Text style={styles.subtitle}>{error || "Please check your connection and try again."}</Text><Pressable onPress={retry} style={styles.button}><Text style={styles.buttonText}>Retry</Text></Pressable></View>)} />
        {loading ? <View style={styles.loading}><ActivityIndicator size="large" color="#202821" /></View> : null}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: "#f7f4ed" },
  webWrap: { flex: 1 },
  loading: { ...StyleSheet.absoluteFillObject, alignItems: "center", justifyContent: "center", backgroundColor: "#f7f4ed" },
  center: { flex: 1, alignItems: "center", justifyContent: "center", padding: 32, backgroundColor: "#f7f4ed" },
  title: { fontSize: 26, fontWeight: "700", color: "#202821", marginBottom: 12, textAlign: "center" },
  subtitle: { fontSize: 16, lineHeight: 24, color: "#465248", textAlign: "center" },
  hint: { fontSize: 14, lineHeight: 21, color: "#6d776e", marginTop: 16, textAlign: "center" },
  button: { marginTop: 24, backgroundColor: "#202821", borderRadius: 12, paddingHorizontal: 28, paddingVertical: 13 },
  buttonText: { color: "#ffffff", fontWeight: "700", fontSize: 16 }
});
