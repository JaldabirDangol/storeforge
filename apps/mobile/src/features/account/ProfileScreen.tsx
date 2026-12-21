/**
 * Profile: the name and contact phone (`PATCH /store/me`), and the email and number the account
 * signs in with. Adding a sign-in email or number goes through a code (`/store/me/email`,
 * `/store/me/phone`); the email cannot be changed once set (the API has no email change).
 */
import { useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, View } from 'react-native';
import { queryKeys, useIsOffline, useSession } from '@/state';
import {
  Button,
  Header,
  ListRow,
  Screen,
  Skeleton,
  SkeletonGroup,
  Text,
  TextField,
  notifyHaptic,
  useTheme,
  useToast,
} from '@/ui';
import { identity, updateProfile, useSignInMethods, type Profile } from './api';
import { AddIdentifier } from './components/AddIdentifier';
import { RowGroup, Section } from './components/Card';
import { ConfirmSheet } from './components/ConfirmSheet';
import { OfflineBanner } from './components/OfflineBanner';
import { SignInRequired } from './components/SignInRequired';
import { accountErrorMessage } from './errors';
import { apiFieldErrors, type FieldErrors } from './field-errors';
import { displayPhone } from './identifiers';

const LABELS = { name: 'name', phone: 'phone number' } as const;
type Field = keyof typeof LABELS;

export function ProfileScreen() {
  const { status, customer } = useSession();
  const { spacing } = useTheme();
  const header = <Header title="Profile" back />;
  if (status === 'signedOut') {
    return (
      <Screen header={header}>
        <SignInRequired
          title="Sign in to see your profile"
          message="Your name, phone and the ways you sign in are kept in your account."
          next="/account/profile"
        />
      </Screen>
    );
  }
  if (!customer) {
    return (
      <Screen header={header}>
        <SkeletonGroup
          label="Loading your profile"
          style={{ padding: spacing[4], gap: spacing[4] }}
        >
          <Skeleton height={48} />
          <Skeleton height={48} />
          <Skeleton height={140} radius="lg" />
        </SkeletonGroup>
      </Screen>
    );
  }
  return (
    <Screen header={header} edges={['bottom']}>
      <ProfileForm customer={customer} />
    </Screen>
  );
}

function ProfileForm({ customer }: { customer: Profile }) {
  const { spacing } = useTheme();
  const queryClient = useQueryClient();
  const toast = useToast();
  const offline = useIsOffline();
  const methods = useSignInMethods();
  const [name, setName] = useState(customer.name ?? '');
  const [phone, setPhone] = useState(customer.phone ?? '');
  const [errors, setErrors] = useState<FieldErrors<Field>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [adding, setAdding] = useState<'email' | 'phone' | null>(null);
  const [signInAgain, setSignInAgain] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [removeBusy, setRemoveBusy] = useState(false);
  const [removeError, setRemoveError] = useState<string | null>(null);

  useEffect(() => {
    setName(customer.name ?? '');
    setPhone(customer.phone ?? '');
  }, [customer.name, customer.phone]);

  const changed = name.trim() !== (customer.name ?? '') || phone.trim() !== (customer.phone ?? '');

  function adopt(profile: Profile) {
    queryClient.setQueryData(queryKeys.me, profile);
  }

  async function save() {
    setSaving(true);
    setErrors({});
    setFormError(null);
    try {
      adopt(
        await updateProfile({
          name: name.trim() ? name.trim() : null,
          phone: phone.trim() ? phone.trim() : null,
        }),
      );
      notifyHaptic('success');
      toast.show({ message: 'Your details are saved', tone: 'success' });
    } catch (error) {
      const fields = apiFieldErrors(error, LABELS);
      setErrors(fields);
      if (Object.keys(fields).length === 0) setFormError(accountErrorMessage(error));
    } finally {
      setSaving(false);
    }
  }

  async function removePhone() {
    setRemoveBusy(true);
    setRemoveError(null);
    try {
      adopt(await identity.removePhone());
      setRemoving(false);
      toast.show({ message: 'You no longer sign in with this number', tone: 'success' });
    } catch (error) {
      setRemoveError(accountErrorMessage(error, 'phone'));
    } finally {
      setRemoveBusy(false);
    }
  }

  const added = (what: string) => (profile: Profile) => {
    adopt(profile);
    setAdding(null);
    notifyHaptic('success');
    toast.show({
      message: `${what} added. Other devices were signed out.`,
      tone: 'success',
    });
  };

  const offersPhone = methods.data?.phone === true;

  return (
    <KeyboardAvoidingView
      style={{ flex: 1 }}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ padding: spacing[4], gap: spacing[6], paddingBottom: spacing[10] }}
      >
        {offline ? (
          <View style={{ marginHorizontal: -spacing[4] }}>
            <OfflineBanner message="You are offline. Changes can be saved once you are back online." />
          </View>
        ) : null}
        <View style={{ gap: spacing[4] }}>
          <Text variant="titleSm" header>
            Your details
          </Text>
          <TextField
            label="Name"
            value={name}
            onChangeText={(text) => {
              setName(text);
              setErrors((e) => ({ ...e, name: undefined }));
            }}
            error={errors.name}
            autoComplete="name"
            textContentType="name"
            autoCapitalize="words"
            maxLength={120}
            returnKeyType="next"
            testID="profile-name"
          />
          <TextField
            label="Contact phone"
            value={phone}
            onChangeText={(text) => {
              setPhone(text);
              setErrors((e) => ({ ...e, phone: undefined }));
            }}
            error={errors.phone}
            helper="For the store to reach you about orders. It is not used to sign in."
            keyboardType="phone-pad"
            autoComplete="tel"
            textContentType="telephoneNumber"
            maxLength={30}
            testID="profile-phone"
          />
          {formError ? (
            <Text variant="bodySm" tone="danger" accessibilityRole="alert">
              {formError}
            </Text>
          ) : null}
          <Button
            label="Save"
            loading={saving}
            disabled={!changed || offline}
            onPress={() => void save()}
            fullWidth
            testID="profile-save"
          />
        </View>

        <View style={{ gap: spacing[3] }}>
          <Text variant="titleSm" header>
            How you sign in
          </Text>
          {signInAgain ? (
            <Section>
              <Text variant="bodyStrong">For your safety, sign in again to make this change.</Text>
              <Text variant="bodySm" tone="secondary">
                Changes to how you sign in need a sign-in from the last 10 minutes.
              </Text>
              <Button
                label="Sign in again"
                variant="secondary"
                size="md"
                onPress={() => {
                  setSignInAgain(false);
                  setAdding(null);
                  router.push({ pathname: '/sign-in', params: { next: '/account/profile' } });
                }}
              />
            </Section>
          ) : null}

          <Section padded={false}>
            <RowGroup>
              <ListRow
                icon="mail-outline"
                title={customer.email ?? 'No email address'}
                subtitle={customer.email ? 'Sign-in email' : 'Add one to sign in by email too'}
              />
              {customer.signInPhone ? (
                <ListRow
                  icon="phone-portrait-outline"
                  title={displayPhone(customer.signInPhone)}
                  subtitle="Sign-in number"
                />
              ) : null}
            </RowGroup>
          </Section>

          {adding ? (
            <Section>
              <AddIdentifier
                channel={adding}
                label={
                  adding === 'email'
                    ? 'Email address'
                    : customer.signInPhone
                      ? 'New sign-in number'
                      : 'Mobile number'
                }
                onDone={added(adding === 'email' ? 'Email address' : 'Number')}
                onCancel={() => setAdding(null)}
                onSignInAgain={() => setSignInAgain(true)}
              />
            </Section>
          ) : (
            <View style={{ gap: spacing[1] }}>
              {customer.email ? null : (
                <Button
                  label="Add an email address"
                  variant="secondary"
                  disabled={offline}
                  onPress={() => setAdding('email')}
                  fullWidth
                />
              )}
              {offersPhone ? (
                <Button
                  label={customer.signInPhone ? 'Change sign-in number' : 'Add a mobile number'}
                  variant="secondary"
                  disabled={offline}
                  onPress={() => setAdding('phone')}
                  fullWidth
                />
              ) : null}
              {customer.signInPhone && customer.email ? (
                <Button
                  label="Stop signing in with this number"
                  variant="ghost"
                  disabled={offline}
                  onPress={() => {
                    setRemoveError(null);
                    setRemoving(true);
                  }}
                  fullWidth
                />
              ) : null}
            </View>
          )}
          {!customer.email ? null : (
            <Text variant="footnote" tone="muted">
              The sign-in email cannot be changed in the app.
            </Text>
          )}
        </View>
      </ScrollView>
      <ConfirmSheet
        visible={removing}
        title="Stop signing in with this number?"
        message={`You will sign in with ${customer.email ?? 'your email'} only.`}
        confirmLabel="Remove number"
        cancelLabel="Keep it"
        destructive
        busy={removeBusy}
        error={removeError}
        onConfirm={() => void removePhone()}
        onClose={() => setRemoving(false)}
      />
    </KeyboardAvoidingView>
  );
}
