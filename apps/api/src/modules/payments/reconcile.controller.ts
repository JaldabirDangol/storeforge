import { Body, Controller, HttpCode, Post, Req } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import type { Request } from 'express';
import { z } from 'zod';
import { Public } from '../../platform/auth/index.js';
import { ProblemException } from '../../platform/http/problem.exception.js';
import { isInternalCaller } from '../../platform/tenancy/internal-caller.js';
import { RECONCILE_PATH } from './reconcile-path.js';
import { PaymentsService } from './payments.service.js';

const Body_ = z.strictObject({ tenantId: z.uuid() });

/**
 * The worker's request, once a minute per store: check open payments and cancel unpaid orders
 * whose time ran out. Outside `api/v1`, so no public host forwards it, and answered only to
 * callers on the internal network. The api does the work because only it holds the provider
 * secrets.
 */
@ApiExcludeController()
@Public()
@Controller(RECONCILE_PATH)
export class ReconcileController {
  constructor(private readonly payments: PaymentsService) {}

  @Post()
  @HttpCode(200)
  reconcile(@Req() req: Request, @Body({ schema: Body_ }) body: z.infer<typeof Body_>) {
    if (!isInternalCaller(req)) {
      throw new ProblemException({ status: 404, code: 'NOT_FOUND', title: 'Not Found' });
    }
    return this.payments.reconcile(body.tenantId);
  }
}
