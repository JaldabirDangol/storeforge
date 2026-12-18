import { Controller, Get } from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { HealthStatus } from '@storeforge/contracts';
import { Public } from '../../platform/auth/index.js';
import { HealthService } from './health.service.js';

@ApiTags('health')
@Public()
@Controller('health')
export class HealthController {
  constructor(private readonly health: HealthService) {}

  @Get('live')
  @ApiOperation({ summary: 'Liveness: the process is up' })
  @ApiResponse({ status: 200, description: 'Process is up', standardSchema: HealthStatus })
  live(): HealthStatus {
    return this.health.live();
  }

  @Get('ready')
  @ApiOperation({ summary: 'Readiness: the database is reachable' })
  @ApiResponse({ status: 200, description: 'Ready to serve traffic', standardSchema: HealthStatus })
  @ApiResponse({ status: 503, description: 'Not ready (problem details)' })
  ready(): Promise<HealthStatus> {
    return this.health.ready();
  }
}
