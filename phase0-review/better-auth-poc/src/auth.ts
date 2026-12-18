// Throwaway Phase 0 spike. Not Phase 1 code.
import { betterAuth } from "better-auth";
import { APIError } from "better-auth/api";
import { organization } from "better-auth/plugins/organization";
import { bearer } from "better-auth/plugins/bearer";
import { createAccessControl } from "better-auth/plugins/access";
import { apiKey } from "@better-auth/api-key";
import { hash, verify, Algorithm } from "@node-rs/argon2";
import { randomBytes } from "node:crypto";
import pg from "pg";

export const DATABASE_URL = process.env.DATABASE_URL ?? "postgres://postgres@127.0.0.1:5443/poc";
export const pool = new pg.Pool({ connectionString: DATABASE_URL });

// Captured "emails" so tests can follow links without an SMTP server.
export const outbox: { kind: string; to: string; url?: string; invitationId?: string }[] = [];

export const ADMIN_ORIGIN = "https://admin.shop.test";

// Our permission vocabulary. "organization", "member", "invitation" and "apiKey"
// are Better Auth's own resources; products/orders are ours.
const statement = {
  organization: ["update", "delete"],
  member: ["create", "update", "delete"],
  invitation: ["create", "cancel"],
  apiKey: ["create", "read", "update", "delete"],
  products: ["read", "write"],
  orders: ["read", "refund"],
} as const;
export const ac = createAccessControl(statement);
export const roles = {
  owner: ac.newRole({
    organization: ["update", "delete"], member: ["create", "update", "delete"],
    invitation: ["create", "cancel"], apiKey: ["create", "read", "update", "delete"],
    products: ["read", "write"], orders: ["read", "refund"],
  }),
  admin: ac.newRole({
    organization: ["update"], member: ["create", "update", "delete"],
    invitation: ["create", "cancel"], apiKey: ["create", "read", "update", "delete"],
    products: ["read", "write"], orders: ["read", "refund"],
  }),
  manager: ac.newRole({ invitation: ["create"], products: ["read", "write"], orders: ["read", "refund"] }),
  staff: ac.newRole({ products: ["read"], orders: ["read"] }),
};

export const RANK = { staff: 1, manager: 2, admin: 3, owner: 4 } as const;

// OWASP minimums for Argon2id: 19 MiB, t=2, p=1.
const argonOpts = { algorithm: Algorithm.Argon2id, memoryCost: 19456, timeCost: 2, parallelism: 1 };

export const auth = betterAuth({
  appName: "poc",
  baseURL: `${ADMIN_ORIGIN}/api/auth`,
  // From the environment, never from source. A test run without one gets a random secret,
  // which is enough here: sessions only have to outlive the run.
  secret: process.env.BETTER_AUTH_SECRET ?? randomBytes(32).toString("hex"),
  trustedOrigins: [ADMIN_ORIGIN],
  database: pool,
  emailAndPassword: {
    enabled: true,
    requireEmailVerification: true,
    password: {
      hash: (password) => hash(password, argonOpts),
      verify: ({ hash: h, password }) => verify(h, password),
    },
  },
  emailVerification: {
    sendOnSignUp: true,
    sendVerificationEmail: async ({ user, url }) => { outbox.push({ kind: "verify", to: user.email, url }); },
  },
  advanced: {
    // Host-only staff cookie. Better Auth only adds "__Secure-" itself, so we turn that off
    // and name the cookie with the stricter "__Host-" prefix, setting Secure ourselves.
    useSecureCookies: false,
    cookies: {
      session_token: { name: "__Host-staff_session", attributes: { secure: true, sameSite: "lax", path: "/" } },
    },
  },
  rateLimit: { enabled: false },
  plugins: [
    organization({
      ac,
      roles,
      invitationExpiresIn: 60 * 60 * 48,
      // Better Auth only stops non-owners from inviting an owner. Our rule: you can't hand out a role
      // above your own. Same check should guard update-member-role in the real build.
      organizationHooks: {
        beforeCreateInvitation: async ({ invitation }) => {
          const { rows } = await pool.query(
            `select role from member where "userId" = $1 and "organizationId" = $2`,
            [invitation.inviterId, invitation.organizationId]);
          const inviterRank = RANK[rows[0]?.role as keyof typeof RANK] ?? 0;
          const targetRank = RANK[invitation.role as keyof typeof RANK] ?? 99;
          if (targetRank > inviterRank) {
            throw new APIError("FORBIDDEN", { message: "Cannot invite above your own role", code: "ROLE_ABOVE_INVITER" });
          }
        },
      },
      sendInvitationEmail: async (data) => {
        outbox.push({ kind: "invite", to: data.email, invitationId: data.id,
          url: `${ADMIN_ORIGIN}/accept-invitation/${data.id}` });
      },
    }),
    bearer(),
    apiKey([
      { configId: "org", references: "organization", defaultPrefix: "sk_org_", rateLimit: { enabled: false },
        permissions: { defaultPermissions: { products: ["read"] } } },
    ]),
  ],
});
