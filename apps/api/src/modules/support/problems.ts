import { ProblemException } from '../../platform/http/index.js';

const problem = (status: number, code: string, title: string, detail: string) =>
  new ProblemException({ status, code, title, detail });
const field = (code: string, title: string, path: string) =>
  new ProblemException({ status: 422, code, title, errors: [{ path, code: code.toLowerCase() }] });

export const notFound = () => problem(404, 'NOT_FOUND', 'Not Found', 'Not found');
export const chatOffline = () =>
  problem(409, 'CHAT_OFFLINE', 'Nobody is there to chat', 'Send a message instead.');
export const ticketClosed = () =>
  problem(409, 'TICKET_CLOSED', 'This ticket is closed', 'Send a new message instead.');
export const tooManyOpen = () =>
  problem(
    409,
    'TOO_MANY_OPEN_TICKETS',
    'There are already many open tickets for this address',
    'Reply on one of them.',
  );
export const threadFull = () =>
  problem(409, 'THREAD_FULL', 'This ticket holds too many messages', 'Open a new one.');
export const faqFull = () =>
  problem(409, 'FAQ_FULL', 'The FAQ is full', 'Remove an entry before adding one.');
export const tooManyQuestions = () =>
  problem(
    409,
    'TOO_MANY_QUESTIONS',
    'Your earlier questions are still waiting',
    'Wait for the store to answer them.',
  );
export const emailRequired = () => field('EMAIL_REQUIRED', 'Give an email address', 'email');
export const notAMember = () =>
  field('NOT_A_MEMBER', 'Only staff of this store can be assigned', 'assigneeUserId');
export const orderUnknown = () => field('ORDER_UNKNOWN', 'No such order', 'orderNumber');
export const answerRequired = () => field('ANSWER_REQUIRED', 'Write an answer first', 'answer');
export const codeInvalid = () => field('CODE_INVALID', 'That code is wrong or has expired', 'code');
