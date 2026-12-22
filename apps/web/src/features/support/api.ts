/** Browser client for the staff side of support. */
import { createApiClient, type ApiClient, type components } from '@storeforge/api-client';
import { useMemo } from 'react';
import { toResult, type ApiResult, type Page, type StaffMe } from '../catalog/api';

type Schemas = components['schemas'];
export type Ticket = Schemas['AdminTicket'];
export type TicketSummary = Schemas['AdminTicketSummary'];
export type TicketUpdate = Schemas['AdminTicketUpdate'];
export type Question = Schemas['AdminQuestion'];
export type Faq = Schemas['FaqEntry'];
export type FaqInput = Schemas['FaqWrite'];
export type Assignee = Schemas['SupportAssigneeList']['items'][number];

export interface TicketFilter {
  status?: Ticket['status'];
  priority?: Ticket['priority'];
  channel?: Ticket['channel'];
  assignee?: 'me' | 'none';
  cursor?: string;
}

export interface SupportApi {
  me(): Promise<ApiResult<StaffMe>>;
  tickets(query: TicketFilter): Promise<ApiResult<Page<TicketSummary>>>;
  ticket(id: string): Promise<ApiResult<Ticket>>;
  write(id: string, body: string, internal: boolean): Promise<ApiResult<Ticket>>;
  update(id: string, body: TicketUpdate): Promise<ApiResult<Ticket>>;
  assignees(): Promise<ApiResult<{ items: Assignee[] }>>;
  settings(): Promise<ApiResult<{ chatEnabled: boolean }>>;
  saveSettings(chatEnabled: boolean): Promise<ApiResult<{ chatEnabled: boolean }>>;
  online(): Promise<ApiResult<unknown>>;
  offline(): Promise<ApiResult<unknown>>;
  questions(query: {
    status?: Question['status'];
    cursor?: string;
  }): Promise<ApiResult<Page<Question>>>;
  moderate(id: string, body: Schemas['QuestionModeration']): Promise<ApiResult<Question>>;
  removeQuestion(id: string): Promise<ApiResult<unknown>>;
  faq(): Promise<ApiResult<{ items: Faq[] }>>;
  saveFaq(id: string | null, body: FaqInput): Promise<ApiResult<Faq>>;
  removeFaq(id: string): Promise<ApiResult<unknown>>;
}

export function createSupportApi(client: ApiClient): SupportApi {
  const at = (id: string) => ({ params: { path: { id } } });
  return {
    me: () => toResult(() => client.GET('/api/v1/admin/me')) as Promise<ApiResult<StaffMe>>,
    tickets: (query) =>
      toResult(() => client.GET('/api/v1/admin/support/tickets', { params: { query } })),
    ticket: (id) => toResult(() => client.GET('/api/v1/admin/support/tickets/{id}', at(id))),
    write: (id, body, internal) =>
      toResult(() =>
        client.POST('/api/v1/admin/support/tickets/{id}/messages', {
          ...at(id),
          body: { body, internal },
        }),
      ),
    update: (id, body) =>
      toResult(() => client.PATCH('/api/v1/admin/support/tickets/{id}', { ...at(id), body })),
    assignees: () => toResult(() => client.GET('/api/v1/admin/support/assignees')),
    settings: () => toResult(() => client.GET('/api/v1/admin/support/settings')),
    saveSettings: (chatEnabled) =>
      toResult(() => client.PUT('/api/v1/admin/support/settings', { body: { chatEnabled } })),
    online: () => toResult(() => client.POST('/api/v1/admin/support/presence')),
    offline: () => toResult(() => client.DELETE('/api/v1/admin/support/presence')),
    questions: (query) =>
      toResult(() => client.GET('/api/v1/admin/support/questions', { params: { query } })),
    moderate: (id, body) =>
      toResult(() => client.PATCH('/api/v1/admin/support/questions/{id}', { ...at(id), body })),
    removeQuestion: (id) =>
      toResult(() => client.DELETE('/api/v1/admin/support/questions/{id}', at(id))),
    faq: () => toResult(() => client.GET('/api/v1/admin/support/faq')),
    saveFaq: (id, body) =>
      id === null
        ? toResult(() => client.POST('/api/v1/admin/support/faq', { body }))
        : toResult(() => client.PUT('/api/v1/admin/support/faq/{id}', { ...at(id), body })),
    removeFaq: (id) => toResult(() => client.DELETE('/api/v1/admin/support/faq/{id}', at(id))),
  };
}

export function useSupportApi(injected?: SupportApi): SupportApi {
  return useMemo(
    () =>
      injected ??
      createSupportApi(
        createApiClient({
          baseUrl: globalThis.window?.location.origin ?? '',
          fetch: (request) => globalThis.fetch(request),
        }),
      ),
    [injected],
  );
}
