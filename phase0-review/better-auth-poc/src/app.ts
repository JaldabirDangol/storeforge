// Throwaway Phase 0 spike. Not Phase 1 code.
import "reflect-metadata";
import {
  CanActivate, Controller, ExecutionContext, ForbiddenException, Get, Injectable, Module,
  NestMiddleware, NotFoundException, Param, Post, Req, SetMetadata, UnauthorizedException, UseGuards,
  MiddlewareConsumer, NestModule, RequestMethod,
} from "@nestjs/common";
import { NestFactory, Reflector } from "@nestjs/core";
import { AllowAnonymous, AuthModule, Session } from "@thallesp/nestjs-better-auth";
import type { UserSession } from "@thallesp/nestjs-better-auth";
import { fromNodeHeaders } from "better-auth/node";
import { ADMIN_ORIGIN, auth, pool } from "./auth.js";

// ---- Our own permission decorator + guard (runs after the library's global AuthGuard) ----
const PERMISSION = "poc:permission";
export const RequirePermission = (p: Record<string, string[]>) => SetMetadata(PERMISSION, p);

@Injectable()
class PermissionGuard implements CanActivate {
  constructor(private reflector: Reflector) {}
  async canActivate(ctx: ExecutionContext) {
    const permissions = this.reflector.get<Record<string, string[]>>(PERMISSION, ctx.getHandler());
    if (!permissions) return true;
    const req = ctx.switchToHttp().getRequest();
    if (!req.session?.session?.activeOrganizationId) throw new ForbiddenException("No active organization");
    // hasPermission throws (APIError 401) when the user is no longer a member of the active org,
    // instead of returning success:false. Without this catch Nest turns it into a 500.
    let ok = false;
    try {
      const res = await auth.api.hasPermission({ headers: fromNodeHeaders(req.headers), body: { permissions } });
      ok = !!res?.success;
    } catch { ok = false; }
    if (!ok) throw new ForbiddenException("Missing permission");
    return true;
  }
}

// ---- Tenant membership guard: the org in the URL must be one the user belongs to ----
@Injectable()
class OrgMemberGuard implements CanActivate {
  async canActivate(ctx: ExecutionContext) {
    const req = ctx.switchToHttp().getRequest();
    const userId = req.session?.user?.id;
    const orgId = req.params.orgId;
    const { rows } = await pool.query(
      `select role from member where "userId" = $1 and "organizationId" = $2`, [userId, orgId]);
    // 404, not 403, so a stranger can't probe which org ids exist.
    if (rows.length === 0) throw new NotFoundException();
    req.tenant = { orgId, role: rows[0].role };
    return true;
  }
}

// ---- Org-scoped API keys for integrations (no cookies involved) ----
@Injectable()
class ApiKeyGuard implements CanActivate {
  async canActivate(ctx: ExecutionContext) {
    const req = ctx.switchToHttp().getRequest();
    const key = req.headers["x-api-key"];
    if (typeof key !== "string") throw new UnauthorizedException();
    const res = await auth.api.verifyApiKey({ body: { key, configId: "org", permissions: { products: ["read"] } } });
    if (!res.valid || !res.key) throw new UnauthorizedException(res.error?.code ?? "invalid key");
    req.tenant = { orgId: res.key.referenceId, via: "api-key" };
    return true;
  }
}

// ---- CSRF for our own routes. Better Auth checks Origin only on /api/auth/*. ----
@Injectable()
class OriginCheckMiddleware implements NestMiddleware {
  use(req: any, _res: any, next: () => void) {
    const unsafe = !["GET", "HEAD", "OPTIONS"].includes(req.method);
    const usesCookie = typeof req.headers.cookie === "string" && req.headers.cookie.includes("staff_session");
    if (unsafe && usesCookie) {
      const origin = req.headers.origin ?? null;
      const site = req.headers["sec-fetch-site"];
      if (origin !== ADMIN_ORIGIN && site !== "same-origin") throw new ForbiddenException("Bad origin");
    }
    next();
  }
}

@Controller("api/v1")
class StaffController {
  @Get("me")
  me(@Session() s: UserSession) {
    return { userId: s.user.id, email: s.user.email, activeOrganizationId: s.session.activeOrganizationId ?? null };
  }

  @UseGuards(OrgMemberGuard)
  @Get("orgs/:orgId/products")
  products(@Req() req: any) { return { orgId: req.tenant.orgId, role: req.tenant.role, items: [] }; }

  @UseGuards(PermissionGuard)
  @RequirePermission({ orders: ["refund"] })
  @Post("orders/:id/refund")
  refund(@Param("id") id: string, @Session() s: UserSession) {
    return { refunded: id, orgId: s.session.activeOrganizationId };
  }

  @UseGuards(PermissionGuard)
  @RequirePermission({ orders: ["read"] })
  @Get("orders")
  orders(@Session() s: UserSession) { return { orgId: s.session.activeOrganizationId, items: [] }; }

  // Same handler shape as refund but outside the origin-check middleware, to show the gap.
  @Post("unprotected-demo")
  demo() { return { ok: true }; }
}

@AllowAnonymous()
@Controller("api/v1/integrations")
class IntegrationController {
  @UseGuards(ApiKeyGuard)
  @Get("products")
  products(@Req() req: any) { return { orgId: req.tenant.orgId, via: req.tenant.via }; }
}

@Module({
  imports: [AuthModule.forRoot({ auth })],
  controllers: [StaffController, IntegrationController],
  providers: [PermissionGuard, OrgMemberGuard, ApiKeyGuard],
})
class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer) {
    consumer.apply(OriginCheckMiddleware)
      .exclude({ path: "api/v1/unprotected-demo", method: RequestMethod.POST })
      .forRoutes({ path: "api/v1/*path", method: RequestMethod.ALL });
  }
}

export async function start(port = 0) {
  const app = await NestFactory.create(AppModule, { bodyParser: false, logger: ["error", "warn"] });
  await app.listen(port, "127.0.0.1");
  const addr = app.getHttpServer().address();
  return { app, url: `http://127.0.0.1:${addr.port}` };
}
