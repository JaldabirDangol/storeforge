import type { INestApplication } from '@nestjs/common';
import {
  DocumentBuilder,
  SwaggerModule,
  type OpenAPIObject,
  type SwaggerDocumentOptions,
} from '@nestjs/swagger';
import { PROBLEM_CONTENT_TYPE, ProblemDetails } from '@storeforge/contracts';
import { z } from 'zod';
import type { AppConfig } from '../config/index.js';

export const DOCS_PATH = 'api/v1/docs';

/**
 * Placeholder settings for building the document outside a deployment. The
 * document depends only on routes and contracts; the pool connects lazily and
 * no request runs, so no database is needed.
 */
export const OPENAPI_EMIT_CONFIG: AppConfig = {
  nodeEnv: 'production',
  port: 0,
  deploymentMode: 'single',
  databaseUrl: 'postgres://openapi-emit.invalid:5432/none',
  adminHost: 'admin.example.com',
  storeHost: 'shop.example.com',
  apiHost: undefined,
  publicHttpsPort: undefined,
  adminOrigin: 'https://admin.example.com',
  // Not a secret: the emitter never signs anything or serves a request.
  rateLimits: { storePerMinute: 600, adminPerMinute: 600 },
  authSecret: 'openapi-emit-placeholder-not-a-secret-0000',
  storage: { driver: 'disk', mediaDir: '/nonexistent/openapi-emit' },
};

type JsonSchema = Record<string, unknown>;

/**
 * Converts Zod contracts to JSON Schema 2020-12, the dialect of OpenAPI 3.1.
 * Schemas with `.meta({ id })` become named components.
 */
export const zodSchemaConverter: NonNullable<SwaggerDocumentOptions['standardSchemaConverter']> = (
  schema,
  { schemaType },
) => {
  if (!(schema instanceof z.ZodType)) return undefined;
  const json = z.toJSONSchema(schema, {
    target: 'draft-2020-12',
    io: schemaType,
    unrepresentable: 'any',
  }) as JsonSchema;
  const { $schema: _dialect, $defs, ...rest } = json;
  return {
    schema: toComponentRefs(rest),
    components: toComponentRefs(($defs as Record<string, JsonSchema> | undefined) ?? {}),
  };
};

/** Points `#/$defs/X` references at `#/components/schemas/X`. */
function toComponentRefs<T>(value: T): T {
  return JSON.parse(JSON.stringify(value).replaceAll('"#/$defs/', '"#/components/schemas/')) as T;
}

/**
 * Builds the OpenAPI 3.1 document from the routes and their Zod contracts.
 * Needs a created app but no database and no listening socket.
 */
export function buildOpenApiDocument(app: INestApplication): OpenAPIObject {
  const config = new DocumentBuilder()
    .setOpenAPIVersion('3.1.0')
    .setTitle('Storeforge API')
    .setDescription(
      'REST API v1. Errors use RFC 9457 problem details (application/problem+json) with a requestId.',
    )
    .setVersion('1')
    .build();
  const document = SwaggerModule.createDocument(app, config, {
    standardSchemaConverter: zodSchemaConverter,
    operationIdFactory: (controllerKey, methodKey) =>
      `${controllerKey.replace(/Controller$/, '')}_${methodKey}`,
  });
  return withProblemResponses(document);
}

/**
 * Adds the ProblemDetails component, gives every declared 4xx/5xx response a
 * problem+json body, and adds a `default` problem response to every operation.
 */
function withProblemResponses(document: OpenAPIObject): OpenAPIObject {
  const converted = zodSchemaConverter(ProblemDetails, { schemaType: 'output' });
  document.components ??= {};
  document.components.schemas = {
    ...document.components.schemas,
    ...(converted?.components as NonNullable<OpenAPIObject['components']>['schemas']),
  };
  const problemContent = {
    [PROBLEM_CONTENT_TYPE]: { schema: { $ref: '#/components/schemas/ProblemDetails' } },
  };
  for (const pathItem of Object.values(document.paths)) {
    for (const method of ['get', 'put', 'post', 'delete', 'patch'] as const) {
      const operation = pathItem[method];
      if (!operation) continue;
      for (const [status, response] of Object.entries(operation.responses)) {
        if (response && Number(status) >= 400 && !('$ref' in response) && !response.content) {
          response.content = problemContent;
        }
      }
      operation.responses.default ??= {
        description: 'Problem details (RFC 9457)',
        content: problemContent,
      };
    }
  }
  return document;
}

/**
 * Serves Swagger UI at /api/v1/docs outside production. In production the
 * document ships as the committed openapi.json; serving it to signed-in staff
 * only comes with staff auth.
 */
export function setupOpenApi(app: INestApplication, config: AppConfig): void {
  if (config.nodeEnv === 'production') return;
  SwaggerModule.setup(DOCS_PATH, app, () => buildOpenApiDocument(app), {
    raw: ['json'],
    jsonDocumentUrl: `${DOCS_PATH}/openapi.json`,
  });
}
