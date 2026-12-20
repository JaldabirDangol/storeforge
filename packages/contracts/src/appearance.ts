import { z } from 'zod';
import { HomeLink } from './homepage.js';

/** The header and footer links (menu editor) and the shop's look (themes). */

export const MAX_HEADER_LINKS = 8;
export const MAX_FOOTER_LINKS = 12;

export const MenuLink = z
  .object({ label: z.string().trim().min(1).max(60), href: HomeLink })
  .meta({ id: 'MenuLink' });
export type MenuLink = z.infer<typeof MenuLink>;

export const Menu = z
  .object({
    /** Null shows the top categories, as a shop that never chose does. */
    header: z.array(MenuLink).max(MAX_HEADER_LINKS).nullable(),
    /** Extra links in the footer. */
    footer: z.array(MenuLink).max(MAX_FOOTER_LINKS),
  })
  .meta({ id: 'Menu' });
export type Menu = z.infer<typeof Menu>;

export const DEFAULT_MENU: Menu = { header: null, footer: [] };

export const THEME_LAYOUTS = ['standard', 'compact', 'roomy'] as const;
export const SECTION_STYLES = ['plain', 'banded', 'lined'] as const;

const colour = z
  .string()
  .regex(/^#[0-9a-f]{6}$/, 'Use a colour such as #f4ede4')
  .nullable();

export const Appearance = z
  .object({
    /** How wide and how spaced the pages are. */
    layout: z.enum(THEME_LAYOUTS),
    /** How the home page sections are told apart. */
    sections: z.enum(SECTION_STYLES),
    /** Page background in the light theme; null keeps the standard one. */
    pageColor: colour,
    /** Background of the top promo bar and home page banners; its text is picked to stay readable. */
    highlightColor: colour,
  })
  .meta({ id: 'Appearance' });
export type Appearance = z.infer<typeof Appearance>;

export const DEFAULT_APPEARANCE: Appearance = {
  layout: 'standard',
  sections: 'plain',
  pageColor: null,
  highlightColor: null,
};
