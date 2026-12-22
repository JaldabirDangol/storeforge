/**
 * Add or edit a saved address (modal, `?id=` to edit). Keyboard-aware, fields in the order a
 * Nepali address is written, the API's field errors next to their fields.
 */
import { router, useLocalSearchParams } from 'expo-router';
import { useRef, useState, type ComponentRef } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, Switch, TextInput, View } from 'react-native';
import { isApiError } from '@/api';
import { useIsOffline, useSession } from '@/state';
import {
  Button,
  Chip,
  EmptyState,
  ErrorState,
  Header,
  IconButton,
  Screen,
  Skeleton,
  SkeletonGroup,
  Text,
  TextField,
  notifyHaptic,
  useTheme,
  useToast,
} from '@/ui';
import { OfflineBanner } from '../account/components/OfflineBanner';
import { SignInRequired } from '../account/components/SignInRequired';
import { apiFieldErrors, type FieldErrors } from '../account/field-errors';
import { oneParam } from '../returns/routes';
import { useAddressMutations, useAddresses, type SavedAddress } from './api';
import {
  FIELD_LABELS,
  PROVINCES,
  initialValues,
  missingFields,
  toBody,
  type AddressField,
  type AddressValues,
} from './form';

const close = () => (router.canGoBack() ? router.back() : router.replace('/addresses'));

export function AddressFormScreen() {
  const params = useLocalSearchParams<{ id?: string }>();
  const id = oneParam(params.id);
  const { status } = useSession();
  const { spacing } = useTheme();
  const addresses = useAddresses();
  const header = (
    <Header
      title={id ? 'Edit address' : 'New address'}
      left={<IconButton icon="close" accessibilityLabel="Close" onPress={close} />}
    />
  );

  if (status === 'signedOut') {
    return (
      <Screen header={header}>
        <SignInRequired
          title="Sign in to save addresses"
          message="Saved addresses make checkout faster on every device."
          next="/addresses"
        />
      </Screen>
    );
  }
  if (id && (status === 'loading' || addresses.isPending)) {
    return (
      <Screen header={header}>
        <SkeletonGroup label="Loading the address" style={{ padding: spacing[4], gap: spacing[4] }}>
          {Array.from({ length: 5 }, (_, i) => (
            <Skeleton key={i} height={48} />
          ))}
        </SkeletonGroup>
      </Screen>
    );
  }
  if (id && addresses.isError) {
    return (
      <Screen header={header}>
        <ErrorState error={addresses.error} onRetry={() => void addresses.refetch()} />
      </Screen>
    );
  }
  const existing = id ? (addresses.data?.find((a) => a.id === id) ?? null) : null;
  if (id && !existing) {
    return (
      <Screen header={header}>
        <EmptyState
          icon="location-outline"
          title="Address not found"
          message="It may have been deleted on another device."
          action={{ label: 'Close', onPress: close }}
        />
      </Screen>
    );
  }
  return (
    <Screen header={header} edges={['bottom']}>
      <AddressForm existing={existing} />
    </Screen>
  );
}

type InputRef = ComponentRef<typeof TextInput>;

export function AddressForm({ existing }: { existing: SavedAddress | null }) {
  const { spacing } = useTheme();
  const toast = useToast();
  const offline = useIsOffline();
  const { create, update } = useAddressMutations();
  const [values, setValues] = useState<AddressValues>(() => initialValues(existing));
  const [errors, setErrors] = useState<FieldErrors<AddressField>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const refs = {
    phone: useRef<InputRef>(null),
    district: useRef<InputRef>(null),
    municipality: useRef<InputRef>(null),
    street: useRef<InputRef>(null),
    landmark: useRef<InputRef>(null),
  };
  const saving = create.isPending || update.isPending;

  function set<K extends keyof AddressValues>(key: K, value: AddressValues[K]) {
    setValues((v) => ({ ...v, [key]: value }));
    if (key in errors) setErrors((e) => ({ ...e, [key]: undefined }));
  }

  async function save() {
    const missing = missingFields(values);
    if (Object.keys(missing).length > 0) {
      setErrors(missing);
      setFormError('Fill in the highlighted fields.');
      return;
    }
    setErrors({});
    setFormError(null);
    try {
      const body = toBody(values);
      if (existing) {
        await update.mutateAsync({
          id: existing.id,
          body: {
            ...body,
            ...(values.isDefault && !existing.isDefault ? { isDefault: true } : {}),
          },
        });
      } else {
        await create.mutateAsync({ ...body, isDefault: values.isDefault });
      }
      notifyHaptic('success');
      toast.show({ message: existing ? 'Address saved' : 'Address added', tone: 'success' });
      close();
    } catch (error) {
      const fields = apiFieldErrors(error, FIELD_LABELS);
      setErrors(fields);
      setFormError(
        isApiError(error) && error.code === 'ADDRESS_LIMIT'
          ? 'You already have 10 saved addresses, the most an account can keep. Delete one first.'
          : Object.keys(fields).length > 0
            ? 'Check the highlighted fields.'
            : isApiError(error) && error.isNetwork
              ? 'No connection. The address was not saved.'
              : 'The address could not be saved. Try again.',
      );
    }
  }

  const field = (name: Exclude<AddressField, 'province'>) => ({
    value: values[name],
    onChangeText: (text: string) => set(name, text),
    error: errors[name],
    testID: `address-${name}`,
  });

  return (
    <KeyboardAvoidingView
      style={{ flex: 1 }}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      keyboardVerticalOffset={0}
    >
      <ScrollView
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="interactive"
        contentContainerStyle={{ padding: spacing[4], gap: spacing[4], paddingBottom: spacing[10] }}
      >
        {offline ? (
          <View style={{ marginHorizontal: -spacing[4] }}>
            <OfflineBanner message="You are offline. The address can be saved once you are back online." />
          </View>
        ) : null}
        <TextField
          label="Full name"
          {...field('name')}
          autoComplete="name"
          textContentType="name"
          autoCapitalize="words"
          maxLength={120}
          returnKeyType="next"
          onSubmitEditing={() => refs.phone.current?.focus()}
          submitBehavior="submit"
        />
        <TextField
          ref={refs.phone}
          label="Phone number"
          {...field('phone')}
          helper="The courier calls this number."
          keyboardType="phone-pad"
          autoComplete="tel"
          textContentType="telephoneNumber"
          maxLength={20}
        />
        <View style={{ gap: spacing[2] }}>
          <Text variant="labelSm" tone="secondary">
            Province
          </Text>
          <View
            accessibilityRole="radiogroup"
            accessibilityLabel="Province"
            style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing[2] }}
          >
            {PROVINCES.map((p) => (
              <Chip
                key={p}
                label={p}
                selected={values.province === p}
                onPress={() => set('province', p)}
                testID={`province-${p}`}
              />
            ))}
          </View>
          {errors.province ? (
            <Text variant="footnote" tone="danger" accessibilityRole="alert">
              {errors.province}
            </Text>
          ) : null}
        </View>
        <TextField
          ref={refs.district}
          label="District"
          {...field('district')}
          placeholder="Kathmandu"
          autoCapitalize="words"
          maxLength={80}
          returnKeyType="next"
          onSubmitEditing={() => refs.municipality.current?.focus()}
          submitBehavior="submit"
        />
        <TextField
          ref={refs.municipality}
          label="Municipality"
          {...field('municipality')}
          placeholder="Kathmandu Metropolitan City, ward 4"
          autoCapitalize="words"
          maxLength={120}
          returnKeyType="next"
          onSubmitEditing={() => refs.street.current?.focus()}
          submitBehavior="submit"
        />
        <TextField
          ref={refs.street}
          label="Street address"
          {...field('street')}
          placeholder="Tole, street, house number"
          autoComplete="street-address"
          textContentType="fullStreetAddress"
          maxLength={200}
          returnKeyType="next"
          onSubmitEditing={() => refs.landmark.current?.focus()}
          submitBehavior="submit"
        />
        <TextField
          ref={refs.landmark}
          label="Landmark (optional)"
          {...field('landmark')}
          placeholder="Near the temple, opposite the school"
          maxLength={200}
          returnKeyType="done"
          onSubmitEditing={() => void save()}
        />
        {existing?.isDefault ? (
          <Text variant="bodySm" tone="secondary">
            This is your default address.
          </Text>
        ) : (
          <View
            style={{ flexDirection: 'row', alignItems: 'center', gap: spacing[3], minHeight: 48 }}
          >
            <Text variant="body" style={{ flex: 1 }} nativeID="default-label">
              {existing ? 'Make this my default address' : 'Use as my default address'}
            </Text>
            <Switch
              value={values.isDefault}
              onValueChange={(v) => set('isDefault', v)}
              accessibilityLabel={
                existing ? 'Make this my default address' : 'Use as my default address'
              }
              testID="address-default"
            />
          </View>
        )}
        {formError ? (
          <Text
            variant="bodySm"
            tone="danger"
            accessibilityRole="alert"
            accessibilityLiveRegion="polite"
          >
            {formError}
          </Text>
        ) : null}
        <Button
          label={existing ? 'Save address' : 'Add address'}
          loading={saving}
          disabled={offline}
          onPress={() => void save()}
          fullWidth
          testID="address-save"
        />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
