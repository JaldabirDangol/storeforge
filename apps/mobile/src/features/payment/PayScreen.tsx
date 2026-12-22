/**
 * Paying an order online. `POST .../pay` (with an Idempotency-Key, kept for a retry of an
 * unanswered request) says where to go: a page to open, a form to post (eSewa) or nothing
 * (already paid). The provider's page runs in a WebView; it sends the shopper back to the
 * store's `/api/v1/store/payments/{id}/return`, which is let through because it is what asks
 * the provider, and which then goes to `https://<store>/orders/<id>?payment=<state>`. There the
 * WebView is stopped and closed, and the confirmation screen shows the order as the API has it.
 */
import { useQueryClient } from '@tanstack/react-query';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, BackHandler, Linking, StyleSheet, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { WebView, type WebViewNavigation } from 'react-native-webview';

// The package's class type defaults its extra props to `undefined`, which makes every prop
// `never`; `object` adds none.
type PaymentWebView = WebView<object>;
import { isApiError, isNetworkError, newIdempotencyKey } from '@/api';
import { env } from '@/config/env';
import { useSession } from '@/state/session';
import { Button, EmptyState, Header, Icon, Spinner, Text, useTheme } from '@/ui';
import { invalidateOrder, useOrderToken } from '../checkout/api';
import { startPayment } from './api';
import { autoPostFormHtml, httpsUrl } from './form-html';
import { confirmationHref } from './href';
import { decideNavigation } from './navigation';

type Source = { uri: string } | { html: string; baseUrl: string };

type State =
  | { kind: 'starting' }
  | { kind: 'web'; source: Source }
  /** `source` set: the provider's page failed to load and is loaded again on retry. */
  | { kind: 'failed'; error: unknown; source?: Source }
  | { kind: 'noAccess' };

interface Failure {
  title: string;
  message: string;
  /** Starting again can help. */
  retry: boolean;
}

function describePayError(error: unknown): Failure {
  if (isNetworkError(error)) {
    return {
      title: 'You are offline',
      message: 'Check your connection, then try again. You will not be charged twice.',
      retry: true,
    };
  }
  if (isApiError(error)) {
    switch (error.code) {
      case 'PAYMENT_PENDING':
        return {
          title: 'A payment is still being checked',
          message:
            'Do not pay again yet. Your order shows the result once the payment service confirms it.',
          retry: false,
        };
      case 'PAYMENT_NOT_POSSIBLE':
        return {
          title: 'This order cannot be paid online',
          message:
            'It may be cancelled, the time to pay may have passed, or online payment is off. Contact the store.',
          retry: false,
        };
      case 'PAYMENT_TOO_MANY_ATTEMPTS':
        return {
          title: 'Too many payment attempts',
          message: 'Contact the store to finish paying for this order.',
          retry: false,
        };
      case 'PAYMENT_PROVIDER_UNAVAILABLE':
        return {
          title: 'The payment service did not answer',
          message: 'Try again in a moment.',
          retry: true,
        };
      case 'IDEMPOTENCY_KEY_IN_PROGRESS':
        return {
          title: 'Still starting your payment',
          message: 'Wait a moment, then try again.',
          retry: true,
        };
      default:
        break;
    }
    if (error.isNotFound) {
      return {
        title: 'This order could not be opened',
        message: 'Open it from your orders, or from the link in your order email.',
        retry: false,
      };
    }
    if (error.isRateLimited) {
      const wait = error.retryAfter ? `${error.retryAfter} seconds` : 'a moment';
      return { title: 'Too many tries', message: `Wait ${wait}, then try again.`, retry: true };
    }
    if (error.isServerError) {
      return {
        title: 'Something went wrong on our side',
        message: 'This is not your fault. Try again in a moment.',
        retry: true,
      };
    }
    return { title: error.title, message: error.detail ?? 'Please try again.', retry: true };
  }
  return { title: 'The payment could not be started', message: 'Please try again.', retry: true };
}

function hostOf(url: string | null): string | null {
  if (!url) return null;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' ? parsed.host : null;
  } catch {
    return null;
  }
}

export function PayScreen() {
  const params = useLocalSearchParams<{ orderId: string; token?: string; from?: string }>();
  const orderId = params.orderId ?? '';
  const fromCheckout = params.from === 'checkout';
  const { colors, spacing, motion } = useTheme();
  const queryClient = useQueryClient();
  const session = useSession();
  const tokenQuery = useOrderToken(orderId, params.token);
  const token = tokenQuery.data;
  const [state, setState] = useState<State>({ kind: 'starting' });
  const [host, setHost] = useState<string | null>(null);
  const [canGoBack, setCanGoBack] = useState(false);
  const key = useRef<string | null>(null);
  const finished = useRef(false);
  const started = useRef(false);
  const web = useRef<PaymentWebView>(null);
  const progress = useSharedValue(0);

  const finish = useCallback(
    (payment: string | null) => {
      if (finished.current) return;
      finished.current = true;
      web.current?.stopLoading();
      void invalidateOrder(queryClient, orderId);
      router.replace(confirmationHref(orderId, payment));
    },
    [orderId, queryClient],
  );

  const start = useCallback(async () => {
    if (token === undefined) return;
    if (!token && !session.isSignedIn) {
      setState({ kind: 'noAccess' });
      return;
    }
    setState({ kind: 'starting' });
    key.current ??= newIdempotencyKey();
    try {
      const result = await startPayment(orderId, token, key.current);
      key.current = null;
      if (result.type === 'paid') {
        finish('paid');
        return;
      }
      if (result.type === 'redirect') {
        const uri = httpsUrl(result.url);
        if (!uri) throw new Error('Not an https payment page');
        setHost(hostOf(uri));
        setState({ kind: 'web', source: { uri } });
        return;
      }
      const html = autoPostFormHtml(result.url, result.fields, 'Opening the payment page');
      if (!html) throw new Error('Not an https payment form');
      setHost(hostOf(result.url));
      setState({ kind: 'web', source: { html, baseUrl: `${env.storeUrl}/` } });
    } catch (error) {
      // An unanswered request (or one still running) is retried with the same key; any other
      // answer ends this attempt.
      const keep =
        isNetworkError(error) ||
        (isApiError(error) && error.code === 'IDEMPOTENCY_KEY_IN_PROGRESS');
      if (!keep) key.current = null;
      setState({ kind: 'failed', error });
    }
  }, [token, session.isSignedIn, orderId, finish]);

  useEffect(() => {
    if (token === undefined || session.status === 'loading' || started.current) return;
    started.current = true;
    void start();
  }, [token, session.status, start]);

  const leave = useCallback(() => {
    if (finished.current) return;
    finished.current = true;
    web.current?.stopLoading();
    void invalidateOrder(queryClient, orderId);
    if (fromCheckout || !router.canGoBack()) router.replace(confirmationHref(orderId));
    else router.back();
  }, [fromCheckout, orderId, queryClient]);

  const confirmLeave = useCallback(() => {
    if (state.kind !== 'web') {
      leave();
      return;
    }
    Alert.alert(
      'Leave the payment?',
      'Your order is placed but not paid yet. You can pay later from the order.',
      [
        { text: 'Keep paying', style: 'cancel' },
        { text: 'Leave', style: 'destructive', onPress: leave },
      ],
    );
  }, [state.kind, leave]);

  // Android back: within the provider's pages first, then the same question as Cancel.
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (state.kind === 'web' && canGoBack) web.current?.goBack();
      else confirmLeave();
      return true;
    });
    return () => sub.remove();
  }, [state.kind, canGoBack, confirmLeave]);

  const onShouldStart = useCallback(
    (request: { url: string }) => {
      const decision = decideNavigation(request.url, env.storeUrl, orderId);
      switch (decision.kind) {
        case 'return':
          finish(decision.payment);
          return false;
        case 'allow':
          return !finished.current;
        case 'external':
          void Linking.openURL(decision.url).catch(() => undefined);
          return false;
        default:
          return false;
      }
    },
    [orderId, finish],
  );

  const onNavigation = useCallback(
    (navigation: WebViewNavigation) => {
      setCanGoBack(navigation.canGoBack);
      const decision = decideNavigation(navigation.url, env.storeUrl, orderId);
      if (decision.kind === 'return') finish(decision.payment);
      else if (decision.kind === 'block') web.current?.stopLoading();
      else {
        const next = hostOf(navigation.url);
        if (next && next !== hostOf(env.storeUrl)) setHost(next);
      }
    },
    [orderId, finish],
  );

  const bar = useAnimatedStyle(() => ({
    opacity: progress.value >= 1 ? 0 : 1,
    transform: [{ scaleX: Math.max(0.02, progress.value) }],
  }));

  const header = (
    <Header
      title="Secure payment"
      left={
        <Button
          label="Cancel"
          variant="ghost"
          size="md"
          onPress={confirmLeave}
          accessibilityHint="Leaves the payment. Your order stays unpaid."
        />
      }
    />
  );

  let body;
  if (state.kind === 'web') {
    body = (
      <View style={styles.fill}>
        <View
          style={[
            styles.hostRow,
            { gap: spacing[1], paddingVertical: spacing[1], backgroundColor: colors.surfaceSunken },
          ]}
          accessible
          accessibilityLabel={host ? `Secure page on ${host}` : 'Secure page'}
        >
          <Icon name="lock-closed" size="sm" color="success" />
          <Text variant="caption" tone="secondary" numberOfLines={1}>
            {host ?? 'Secure page'}
          </Text>
        </View>
        <View style={styles.track} importantForAccessibility="no-hide-descendants">
          <Animated.View
            style={[
              styles.progress,
              { backgroundColor: colors.accent, transformOrigin: 'left' },
              bar,
            ]}
          />
        </View>
        <WebView<object>
          ref={web}
          testID="pay-webview"
          source={state.source}
          originWhitelist={['*']}
          onShouldStartLoadWithRequest={onShouldStart}
          onNavigationStateChange={onNavigation}
          onLoadProgress={(event) => {
            const value = event.nativeEvent.progress;
            progress.value = motion.reduced ? value : withTiming(value, { duration: 150 });
          }}
          onError={() =>
            setState({
              kind: 'failed',
              error: new TypeError('The payment page did not load'),
              source: state.source,
            })
          }
          setSupportMultipleWindows={false}
          javaScriptCanOpenWindowsAutomatically={false}
          allowsBackForwardNavigationGestures
          allowFileAccess={false}
          mixedContentMode="never"
          incognito
          startInLoadingState
          renderLoading={() => (
            <View style={[StyleSheet.absoluteFill, styles.center, { backgroundColor: colors.bg }]}>
              <Spinner size="large" delay={0} accessibilityLabel="Loading the payment page" />
            </View>
          )}
          style={{ backgroundColor: colors.bg }}
        />
      </View>
    );
  } else if (state.kind === 'failed') {
    const failure = describePayError(state.error);
    const { source } = state;
    const retry = source ? () => setState({ kind: 'web', source }) : () => void start();
    body = (
      <EmptyState
        icon={isNetworkError(state.error) ? 'cloud-offline-outline' : 'card-outline'}
        title={failure.title}
        message={failure.message}
        action={
          failure.retry
            ? { label: 'Try again', onPress: retry }
            : { label: 'View order', onPress: leave }
        }
        secondaryAction={failure.retry ? { label: 'Pay later', onPress: leave } : undefined}
      />
    );
  } else if (state.kind === 'noAccess') {
    body = (
      <EmptyState
        icon="lock-closed-outline"
        title="This order could not be opened"
        message="Sign in, or open the order from the link in your order email, to pay for it."
        action={{ label: 'Sign in', onPress: () => router.push('/sign-in') }}
        secondaryAction={{ label: 'Close', onPress: leave }}
      />
    );
  } else {
    body = (
      <View
        style={[styles.fill, styles.center, { gap: spacing[3] }]}
        accessibilityLiveRegion="polite"
      >
        <Spinner size="large" delay={0} accessibilityLabel="Opening secure payment" />
        <Text variant="body" tone="secondary">
          Opening secure payment…
        </Text>
      </View>
    );
  }

  return (
    <View style={[styles.fill, { backgroundColor: colors.bg }]}>
      {header}
      {body}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  center: { alignItems: 'center', justifyContent: 'center' },
  hostRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center' },
  track: { height: 2, overflow: 'hidden' },
  progress: { height: 2, width: '100%' },
});
