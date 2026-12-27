import React, { useEffect, useState, useRef } from "react";
import {
  AppState,
  BackHandler,
  Keyboard,
  SafeAreaView,
  StyleSheet,
  Text,
  View,
  TouchableOpacity,
  TextInput,
  ScrollView,
  Linking,
} from "react-native";
import { getDocumentAsync } from "expo-document-picker";
import { File, Paths } from "expo-file-system";
import { requests, inbox, views, webMessage } from "./inbox";
import { readCopy } from "./unlock";
function Action({ title, run, disabled = false }) {
  return (
    <TouchableOpacity
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      style={[s.action, { opacity: disabled ? 0.55 : 1 }]}
      onPress={run}
    >
      <Text style={s.white}>{title}</Text>
    </TouchableOpacity>
  );
}
export default function App() {
  const [copy, setCopy] = useState(""),
    [password, setPassword] = useState(""),
    [mail, setMail] = useState(null),
    [selected, select] = useState(null),
    [query, search] = useState(""),
    [error, say] = useState(""),
    [busy, setBusy] = useState(false);
  const [view, filter] = useState("All"),
    [oldest, sort] = useState(false);
  const generation = useRef(0);
  const scroll = useRef(null);
  const listOffset = useRef(0);
  useEffect(() => {
    if (!mail) listOffset.current = 0;
    scroll.current?.scrollTo({
      y: selected ? 0 : listOffset.current,
      animated: false,
    });
  }, [selected, mail]);
  useEffect(() => {
    if (!selected) return;
    const listener = BackHandler.addEventListener("hardwareBackPress", () => {
      select(null);
      return true;
    });
    return () => listener.remove();
  }, [selected]);
  function lock() {
    generation.current++;
    setPassword("");
    setMail(null);
    select(null);
    search("");
    filter("All");
    sort(false);
    say("");
  }
  useEffect(() => {
    const listener = AppState.addEventListener("change", (state) => {
      if (state !== "active") lock();
    });
    return () => listener.remove();
  }, []);
  async function choose() {
    lock();
    setCopy("");
    try {
      const result = await getDocumentAsync({
        type: "application/json",
        copyToCacheDirectory: true,
      });
      if (result.canceled) return;
      const item = result.assets[0];
      const file = new File(item.uri);
      try {
        if (!file.size || file.size > 2000000) throw Error();
        setCopy(await file.text());
      } finally {
        if (
          file.uri.startsWith(Paths.cache.uri.replace(/\/$/, "") + "/") &&
          file.exists
        )
          file.delete();
      }
    } catch {
      say("Choose a Mailora encrypted JSON file under 2 MB.");
    }
  }
  async function open() {
    if (busy || !password) return;
    Keyboard.dismiss();
    const current = generation.current;
    setBusy(true);
    say("");
    setPassword("");
    try {
      const messages = await readCopy(copy, password);
      if (current === generation.current) setMail(messages);
    } catch {
      if (current === generation.current)
        say("Check your passphrase and file.");
    } finally {
      setBusy(false);
    }
  }
  const problem = error ? (
    <Text
      accessibilityRole="alert"
      accessibilityLiveRegion="assertive"
      style={s.body}
    >
      {error}
    </Text>
  ) : null;
  const results = mail ? inbox(mail, query, view, oldest) : [];
  const link = webMessage(selected?.id);
  return (
    <SafeAreaView style={s.screen}>
      <ScrollView
        ref={scroll}
        automaticallyAdjustKeyboardInsets
        keyboardDismissMode="on-drag"
        onScroll={(event) => {
          if (mail && !selected)
            listOffset.current = event.nativeEvent.contentOffset.y;
        }}
        contentContainerStyle={s.pad}
        keyboardShouldPersistTaps="handled"
      >
        <Text style={s.brand}>MAILORA / OFFLINE</Text>
        <Text accessibilityRole="header" style={s.title}>
          {selected ? "Message" : mail ? "Saved inbox" : "Mailora Reader"}
        </Text>
        {mail ? (
          <>
            {problem}
            <Action title="Lock" run={lock} />
            {selected ? (
              <>
                <Action title="Back to inbox" run={() => select(null)} />
                <Text accessibilityRole="header" style={s.heading}>
                  {selected.subject || "No subject"}
                </Text>
                <Text style={s.hint}>
                  {selected.from} · {new Date(selected.date).toLocaleString()}
                </Text>
                {selected.fileCount > 0 && (
                  <Text style={s.hint}>
                    Attachments in Gmail · {selected.fileCount}
                  </Text>
                )}
                {link && (
                  <Action
                    title="Open in Mailora to reply"
                    run={() =>
                      Linking.openURL(link).catch(() =>
                        say("Could not open browser."),
                      )
                    }
                  />
                )}
                {!!requests(selected.body).length && (
                  <View>
                    <Text style={s.brand}>
                      Possible requests · check the original
                    </Text>
                    {requests(selected.body).map((line, i) => (
                      <Text key={i} style={s.hint}>
                        {line.slice(0, 240)}
                      </Text>
                    ))}
                  </View>
                )}
                <Text selectable style={s.body}>
                  {selected.body}
                </Text>
              </>
            ) : (
              <>
                <TextInput
                  style={s.input}
                  accessibilityLabel="Search saved mail"
                  placeholder="Search saved mail"
                  placeholderTextColor="#595b75"
                  accessibilityRole="search"
                  returnKeyType="search"
                  autoCapitalize="none"
                  autoCorrect={false}
                  clearButtonMode="while-editing"
                  value={query}
                  onChangeText={search}
                />
                <View
                  style={{ flexDirection: "row", gap: 6, flexWrap: "wrap" }}
                >
                  {views.map((v) => (
                    <TouchableOpacity
                      key={v}
                      accessibilityRole="button"
                      accessibilityState={{ selected: v === view }}
                      onPress={() => filter(v)}
                      style={{
                        borderRadius: 10,
                        minHeight: 48,
                        minWidth: 48,
                        justifyContent: "center",
                        alignItems: "center",
                        padding: 10,
                        backgroundColor: view === v ? "#5941c9" : "white",
                      }}
                    >
                      <Text style={view === v ? s.white : s.hint}>{v}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
                <TouchableOpacity
                  accessibilityRole="button"
                  accessibilityHint={
                    oldest
                      ? "Show newest messages first"
                      : "Show oldest messages first"
                  }
                  style={{ minHeight: 48, justifyContent: "center" }}
                  onPress={() => sort(!oldest)}
                >
                  <Text style={s.brand}>
                    {oldest ? "Oldest first ↑" : "Newest first ↓"}
                  </Text>
                </TouchableOpacity>
                {!results.length && (
                  <Text style={s.body}>
                    No matches. Older exports support the All filter only.
                  </Text>
                )}
                <Text accessibilityLiveRegion="polite" style={s.hint}>
                  {results.length} messages · Saved copy only
                </Text>
                {results.map((m, i) => (
                  <TouchableOpacity
                    key={i}
                    accessibilityRole="button"
                    accessibilityHint="Read saved message"
                    style={s.card}
                    onPress={() => {
                      Keyboard.dismiss();
                      select(m);
                    }}
                  >
                    <Text style={s.hint} numberOfLines={1}>
                      {m.from}
                    </Text>
                    <Text style={s.heading}>
                      {m.starred ? "★ " : ""}
                      {m.subject || "No subject"}
                    </Text>
                    <Text style={s.hint}>
                      {new Date(m.date).toLocaleDateString()}
                      {m.unread ? " · Unread" : ""}
                      {m.fileCount > 0 ? " · Files" : ""}
                    </Text>
                    <Text numberOfLines={2} style={s.body}>
                      {m.body}
                    </Text>
                  </TouchableOpacity>
                ))}
              </>
            )}
          </>
        ) : (
          <>
            <Text style={s.body}>
              In Mailora, open Smart Inbox → Offline reading. Choose the mobile
              export option before saving a copy.
            </Text>
            <Action
              title={copy ? "Choose another file" : "Choose encrypted copy"}
              run={choose}
              disabled={busy}
            />
            {problem}
            {!!copy && (
              <>
                <TextInput
                  style={s.input}
                  accessibilityLabel="Offline passphrase"
                  placeholder="Offline passphrase"
                  placeholderTextColor="#595b75"
                  secureTextEntry
                  editable={!busy}
                  returnKeyType="go"
                  onSubmitEditing={open}
                  autoCorrect={false}
                  autoCapitalize="none"
                  value={password}
                  onChangeText={setPassword}
                />
                <Action
                  title={busy ? "Opening…" : "Unlock"}
                  run={open}
                  disabled={busy || !password}
                />
              </>
            )}
            <Text style={s.hint}>
              Your mail stays on this device. The reader locks when you leave.
              Delete the original file yourself when finished.
            </Text>
            <Action
              title="Open Mailora in browser"
              run={() =>
                Linking.openURL("https://mailora-agent.pages.dev/").catch(() =>
                  say("Could not open the browser."),
                )
              }
            />
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}
const s = StyleSheet.create({
  screen: { backgroundColor: "#f5f5fc", flex: 1 },
  pad: { padding: 24, paddingTop: 52, gap: 16 },
  brand: { letterSpacing: 2, color: "#5646ba", fontWeight: "700" },
  title: { fontSize: 32, fontWeight: "800", color: "#21213c" },
  heading: { fontSize: 18, fontWeight: "700", color: "#21213c" },
  body: { fontSize: 16, lineHeight: 24, color: "#282940" },
  hint: { fontSize: 14, lineHeight: 20, color: "#595b75" },
  action: { backgroundColor: "#5941c9", padding: 15, borderRadius: 14 },
  white: {
    color: "white",
    textAlign: "center",
    fontSize: 16,
    fontWeight: "600",
  },
  input: {
    backgroundColor: "white",
    padding: 16,
    borderWidth: 1,
    borderColor: "#75778a",
    fontSize: 16,
    borderRadius: 12,
    color: "#21213c",
  },
  card: { backgroundColor: "white", padding: 16, borderRadius: 14, gap: 6 },
});
