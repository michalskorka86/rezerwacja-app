import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import {
  Animated,
  Easing,
  Keyboard,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { C, Fonts } from '@/constants/theme';
import { ustawEkran } from '@/stan/zglos';

import { WarstwaKomunikatow } from './Komunikaty';

type ArkuszApi = {
  naGore: () => void;
  ustawWstecz: (f: (() => void) | null) => void;
  ustawTytul: (t: string | null) => void;
  /** false = treść się nie przewija (np. podczas składania podpisu palcem) */
  ustawPrzewijanie: (tak: boolean) => void;
};
const ArkuszKontekst = createContext<ArkuszApi | null>(null);

/**
 * Dla ekranów wewnątrz arkusza (np. formularz wynajmu na miejscu listy): po otwarciu przewija arkusz na górę,
 * a przycisk Wstecz w telefonie (i „← Wstecz” na pełnym ekranie) woła `wstecz` (np. wróć do listy) zamiast zamykać całość.
 * `tytul` — na pełnym ekranie zastępuje tytuł w nagłówku (np. „👥 Użytkownicy” w Ustawieniach).
 */
/** Wyłącza przewijanie arkusza na czas rysowania podpisu (inaczej ruch palca przewijałby ekran). */
export function usePrzewijanieArkusza() {
  const api = useContext(ArkuszKontekst);
  return (tak: boolean) => api?.ustawPrzewijanie(tak);
}

export function usePodstronaArkusza(wstecz: () => void, tytul?: string) {
  const api = useContext(ArkuszKontekst);
  useEffect(() => {
    api?.naGore();
  }, [api]);
  useEffect(() => {
    api?.ustawWstecz(wstecz);
    return () => api?.ustawWstecz(null);
  }, [api, wstecz]);
  useEffect(() => {
    if (!tytul) return;
    api?.ustawTytul(tytul);
    return () => api?.ustawTytul(null);
  }, [api, tytul]);
}

/**
 * Arkusz od dołu jak .sheet w PWA: przyciemnione tło, zaokrąglona góra, nagłówek z tytułem i ✕.
 * Zamykanie: ✕, dotknięcie tła albo Wstecz w telefonie — BEZ przeciągania w dół (tak ustalono w PWA).
 */
export function Arkusz({
  widoczny,
  onZamknij,
  tytul,
  nazwa,
  children,
  zamknijTekst = '✕',
  bezPaddingu,
  wysokosc = 0.92,
  stopka,
  bezNaglowka,
  pelnyEkran,
  nakladka,
}: {
  widoczny: boolean;
  onZamknij: () => void;
  tytul?: ReactNode;
  /** nazwa okna do zgłoszeń błędów (np. 'szczegoly') */
  nazwa?: string;
  children: ReactNode;
  /** tekst przycisku zamknięcia (np. „Gotowe” w dodatkach) */
  zamknijTekst?: string;
  bezPaddingu?: boolean;
  /** największa wysokość jako część ekranu (92vh w PWA, 96–98vh przy Wynajmie/Zadaniach) */
  wysokosc?: number;
  /** stały pasek na dole (np. przycisk Zapisz) */
  stopka?: ReactNode;
  bezNaglowka?: boolean;
  /**
   * Cały ekran zamiast arkusza od dołu (Wynajem, Zadania): wsuwa się z prawej, nagłówek „☰ · tytuł · ← Wstecz”.
   * `lewo` = przycisk ☰ (menu z boku).
   */
  pelnyEkran?: { lewo: ReactNode; tlo?: string; /** zamiast „← Wstecz” (np. nic w formularzu — tam „✕ Anuluj” po lewej) */ prawo?: ReactNode };
  /** warstwa nad treścią, w tym samym oknie (menu z boku otwarte z pełnego ekranu); gdy jest — Wstecz woła onZamknij */
  nakladka?: ReactNode;
}) {
  const { height, width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [pokaz, setPokaz] = useState(widoczny);
  const [anim] = useState(() => new Animated.Value(0));
  // otwarcie: od razu w tym samym renderze (zamknięcie czeka na koniec animacji)
  if (widoczny && !pokaz) setPokaz(true);
  const przewijanie = useRef<ScrollView>(null);
  const znacznik = useRef<View>(null);
  const wstecz = useRef<(() => void) | null>(null);
  const [tytulPodstrony, setTytulPodstrony] = useState<string | null>(null);
  const [przewijanie_, setPrzewijanie] = useState(true);
  const [api] = useState<ArkuszApi>(() => ({
    naGore: () => przewijanie.current?.scrollTo({ y: 0, animated: false }),
    ustawWstecz: (f) => {
      wstecz.current = f;
    },
    ustawTytul: setTytulPodstrony,
    ustawPrzewijanie: setPrzewijanie,
  }));

  useEffect(() => {
    if (widoczny) {
      if (nazwa) ustawEkran(nazwa);
      Animated.timing(anim, { toValue: 1, duration: 300, easing: Easing.bezier(0.32, 0.72, 0, 1), useNativeDriver: true }).start();
    } else {
      Animated.timing(anim, { toValue: 0, duration: 200, useNativeDriver: true }).start(() => setPokaz(false));
    }
  }, [widoczny, anim, nazwa]);

  // Klawiatura nie zmniejsza okna (Android: aplikacja rysowana pod paskami systemu; iPhone: arkusz na cały ekran),
  // więc arkusz sam podnosi się nad klawiaturę i przewija tak, żeby pole, w którym się pisze, było widać
  // (np. „Uwagi”, „Instrukcje dla instruktora”). Poprawka 02.12: na iPhonie klawiatura zasłaniała pole Uwagi.
  const [klawiatura, setKlawiatura] = useState(0);
  useEffect(() => {
    if (Platform.OS === 'web' || !pokaz) return;
    const ios = Platform.OS === 'ios';
    const pokazana = Keyboard.addListener(ios ? 'keyboardWillShow' : 'keyboardDidShow', (e) => {
      setKlawiatura(e.endCoordinates.height);
      setTimeout(() => {
        const pole = TextInput.State.currentlyFocusedInput();
        const sv = przewijanie.current;
        if (!pole || !sv) return;
        const poczatek = znacznik.current;
        if (!poczatek) return;
        // położenia w oknie (działa w nowej architekturze RN): pole względem początku treści arkusza
        poczatek.measureInWindow((_x, gora) => {
          pole.measureInWindow((_px, poleY) => sv.scrollTo({ y: Math.max(0, poleY - gora - 90), animated: true }));
        });
      }, ios ? 350 : 80);
    });
    const schowana = Keyboard.addListener(ios ? 'keyboardWillHide' : 'keyboardDidHide', () => setKlawiatura(0));
    return () => {
      pokazana.remove();
      schowana.remove();
    };
  }, [pokaz]);

  if (!pokaz) return null;
  const przesun = anim.interpolate({ inputRange: [0, 1], outputRange: [pelnyEkran ? width : height, 0] });

  return (
    <Modal visible transparent animationType="none" onRequestClose={() => (!nakladka && wstecz.current ? wstecz.current() : onZamknij())} statusBarTranslucent navigationBarTranslucent>
      <KeyboardAvoidingView behavior={undefined} style={styles.flex}>
        {pelnyEkran ? null : (
          <Animated.View style={[StyleSheet.absoluteFill, styles.tlo, { opacity: anim }]}>
            <Pressable style={styles.flex} onPress={onZamknij} accessibilityLabel="Zamknij" />
          </Animated.View>
        )}
        <Animated.View
          style={[
            styles.arkusz,
            pelnyEkran
              ? { top: 0, bottom: klawiatura, borderRadius: 0, paddingTop: insets.top, backgroundColor: pelnyEkran.tlo ?? C.surface, transform: [{ translateX: przesun }] }
              : { bottom: klawiatura, maxHeight: Math.max(height * wysokosc - klawiatura, 200), transform: [{ translateY: przesun }] },
            { paddingBottom: stopka || klawiatura ? 0 : insets.bottom },
          ]}>
          {pelnyEkran ? (
            <View style={[styles.hdr, styles.hdrPelny, { backgroundColor: C.surface }]}>
              {pelnyEkran.lewo}
              <Text style={styles.tytul} numberOfLines={1}>
                {tytulPodstrony ?? tytul}
              </Text>
              {'prawo' in pelnyEkran ? pelnyEkran.prawo : <Zamknij tekst="← Wstecz" onPress={() => (wstecz.current ? wstecz.current() : onZamknij())} />}
            </View>
          ) : bezNaglowka ? null : (
            <View style={styles.hdr}>
              {typeof tytul === 'string' || tytul === undefined ? (
                <Text style={styles.tytul} numberOfLines={1}>
                  {tytul}
                </Text>
              ) : (
                <View style={styles.flex}>{tytul}</View>
              )}
              <Zamknij tekst={zamknijTekst} onPress={onZamknij} />
            </View>
          )}
          <ScrollView
            ref={przewijanie}
            style={pelnyEkran ? styles.flex : styles.scroll}
            scrollEnabled={przewijanie_}
            contentContainerStyle={bezPaddingu ? { paddingBottom: 40 } : styles.body}
            keyboardShouldPersistTaps="handled">
            <View ref={znacznik} collapsable={false} />
            <ArkuszKontekst.Provider value={api}>{children}</ArkuszKontekst.Provider>
          </ScrollView>
          {stopka ? <View style={[styles.stopka, { paddingBottom: 10 + (klawiatura ? 0 : insets.bottom) }]}>{stopka}</View> : null}
        </Animated.View>
        {nakladka}
        <WarstwaKomunikatow />
      </KeyboardAvoidingView>
    </Modal>
  );
}

/** Okrągły przycisk ✕ (.sheet-close) albo tekstowy („Gotowe”). */
export function Zamknij({ tekst = '✕', onPress, style }: { tekst?: string; onPress: () => void; style?: StyleProp<ViewStyle> }) {
  const okragly = tekst === '✕';
  return (
    <Pressable
      onPress={onPress}
      hitSlop={14}
      accessibilityRole="button"
      accessibilityLabel={okragly ? 'Zamknij' : tekst}
      style={({ pressed }) => [okragly ? styles.zamknij : styles.zamknijTekst, pressed && { opacity: 0.6 }, style]}>
      <Text style={[styles.zamknijTxt, !okragly && { color: C.text, fontFamily: Fonts.semibold }]}>{tekst}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  tlo: { backgroundColor: 'rgba(0,0,0,0.35)' },
  arkusz: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: C.surface,
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    overflow: 'hidden',
  },
  hdr: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    paddingTop: 12,
    paddingBottom: 10,
    paddingHorizontal: 16,
    borderBottomWidth: 1,
    borderBottomColor: C.border,
  },
  hdrPelny: { paddingTop: 10, paddingHorizontal: 12, gap: 8 },
  tytul: { flex: 1, fontFamily: Fonts.semibold, fontSize: 16, letterSpacing: -0.3, color: C.text },
  scroll: { flexGrow: 0 },
  body: { paddingTop: 14, paddingHorizontal: 16, paddingBottom: 80 },
  stopka: { paddingHorizontal: 16, paddingTop: 10, borderTopWidth: 1, borderTopColor: C.border, backgroundColor: C.surface },
  zamknij: { width: 28, height: 28, borderRadius: 14, backgroundColor: C.bg, alignItems: 'center', justifyContent: 'center' },
  zamknijTekst: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 9, backgroundColor: C.bg },
  zamknijTxt: { fontSize: 15, color: C.text2, fontFamily: Fonts.medium },
});
