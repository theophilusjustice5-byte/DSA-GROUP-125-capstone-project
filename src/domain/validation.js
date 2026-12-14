// Small pure checks shared by the services. They throw DomainError('VALIDATION').
// (requireText and requireWholeNumber already exist in inventory.js and are reused from there.)

import { DomainError } from './errors.js';

// A JSON body must be an object like { "title": "..." }. A missing body counts as {}.
export function requireObject(value) {
  if (value === undefined) return {};
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new DomainError('VALIDATION', 'Request body must be a JSON object');
  }
  return value;
}

// Returns the date as an ISO string. Numbers, null and "" are not dates here.
export function requireIsoDate(value, field) {
  if (typeof value !== 'string' || Number.isNaN(new Date(value).getTime())) {
    throw new DomainError('VALIDATION', `${field} must be a valid date`);
  }
  return new Date(value).toISOString();
}

export function optionalText(value, field) {
  if (value === undefined) return '';
  if (typeof value !== 'string') throw new DomainError('VALIDATION', `${field} must be text`);
  return value.trim();
}
