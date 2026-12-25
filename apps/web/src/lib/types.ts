import type { paths } from './api-types';

// These follow the API's own description, so a change there that breaks a page fails the type check here.
export type GetPath = { [P in keyof paths]: paths[P] extends { get: { responses: { 200: { content: unknown } } } } ? P : never }[keyof paths];
export type Answer<P extends GetPath> = paths[P] extends { get: { responses: { 200: { content: { 'application/json': infer A } } } } } ? A : never;

export type NowView = Answer<'/now'>;
export type SiteView = Answer<'/sites/{id}'>;
export type SiteSettings = SiteView['site'];
export type IncidentBrief = Answer<'/incidents'>[number];
export type ErrorGroup = Answer<'/errors'>['groups'][number];
export type SpeedPoint = Answer<'/sites/{id}/speed'>[number];
export type Settings = Answer<'/settings'>;
