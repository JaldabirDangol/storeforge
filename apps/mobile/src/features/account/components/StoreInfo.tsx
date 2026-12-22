/**
 * Help & contact (the store's own email and phone from the storefront) and the store's text pages.
 * Shown on the account tab whether or not the shopper is signed in.
 */
import { useState } from 'react';
import { Linking } from 'react-native';
import { useStorefront } from '@/data';
import { ListRow, useToast } from '@/ui';
import { pageSlugOf, type StorePageSlug } from '../api';
import { RowGroup, Section } from './Card';
import { PageReader } from './PageReader';

const PAGE_ICONS: Record<
  StorePageSlug,
  | 'shield-checkmark-outline'
  | 'document-text-outline'
  | 'return-down-back-outline'
  | 'information-circle-outline'
  | 'chatbubble-ellipses-outline'
> = {
  privacy: 'shield-checkmark-outline',
  terms: 'document-text-outline',
  returns: 'return-down-back-outline',
  about: 'information-circle-outline',
  contact: 'chatbubble-ellipses-outline',
};

export function StoreInfo() {
  const storefront = useStorefront();
  const toast = useToast();
  const [open, setOpen] = useState<{ slug: StorePageSlug; label: string } | null>(null);
  const [visible, setVisible] = useState(false);
  const data = storefront.data;
  if (!data) return null;

  const pages = data.pages.flatMap((link) => {
    const slug = pageSlugOf(link.href);
    return slug ? [{ slug, label: link.label }] : [];
  });
  const { email, phone } = data.contact;

  async function openUrl(url: string, what: string) {
    try {
      await Linking.openURL(url);
    } catch {
      toast.show({ message: `This phone cannot open ${what}.`, tone: 'danger' });
    }
  }

  return (
    <>
      {email || phone ? (
        <Section title="Help & contact" padded={false}>
          <RowGroup>
            {email ? (
              <ListRow
                icon="mail-outline"
                title="Email the store"
                subtitle={email}
                accessibilityHint="Opens your email app"
                onPress={() => void openUrl(`mailto:${email}`, 'email')}
              />
            ) : null}
            {phone ? (
              <ListRow
                icon="call-outline"
                title="Call the store"
                subtitle={phone}
                accessibilityHint="Opens the phone app"
                onPress={() => void openUrl(`tel:${phone.replace(/[^\d+]/g, '')}`, 'calls')}
              />
            ) : null}
          </RowGroup>
        </Section>
      ) : null}
      {pages.length > 0 ? (
        <Section title={`About ${data.name}`} padded={false}>
          <RowGroup>
            {pages.map((page) => (
              <ListRow
                key={page.slug}
                icon={PAGE_ICONS[page.slug]}
                title={page.label}
                onPress={() => {
                  setOpen(page);
                  setVisible(true);
                }}
              />
            ))}
          </RowGroup>
        </Section>
      ) : null}
      <PageReader
        slug={open?.slug ?? null}
        label={open?.label ?? ''}
        visible={visible}
        onClose={() => setVisible(false)}
      />
    </>
  );
}
