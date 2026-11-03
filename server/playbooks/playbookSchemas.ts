import { z } from 'zod';
import { PLAY_FIELD_HASH_PROFILES, PLAY_FIELD_ZONES } from './playDiagram';

const UnitSchema = z.enum(['OFFENSE', 'DEFENSE', 'SPECIAL_TEAMS']);
const CoordinateSchema = z.number().finite().min(0).max(1);
const DraftCoordinateSchema = CoordinateSchema.nullable();

const PlayerSchema = z.object({
  playerId: z.string().min(1).max(128),
  label: z.string().trim().max(40),
  position: z.string().trim().max(32),
  x: DraftCoordinateSchema,
  y: DraftCoordinateSchema
}).strict();

const SideSchema = z.object({
  players: z.array(PlayerSchema).max(11),
  formationName: z.string().trim().max(128).nullable(),
  receiverDistribution: z.enum([
    '0X3', '3X0', '0X4', '4X0', '0X5', '5X0', '1X1', '1X2', '2X1',
    '1X3', '3X1', '2X2', '2X3', '3X2', '1X4', '4X1', 'UNKNOWN'
  ]).nullable(),
  classificationEvidence: z.object({
    source: z.enum(['COACH_AUTHORED', 'VQC_ANALYTICS', 'VQC_REFERENCE']),
    status: z.enum(['REVIEW_REQUIRED', 'COACH_REVIEWED', 'UNKNOWN']),
    snapId: z.string().max(128).optional(),
    note: z.string().max(600).optional()
  }).strict()
}).strict();

const RouteSchema = z.object({
  routeId: z.string().min(1).max(128),
  playerId: z.string().min(1).max(128),
  points: z.array(z.object({ x: CoordinateSchema, y: CoordinateSchema }).strict()).min(2).max(32),
  style: z.enum(['ROUTE', 'BLOCK', 'MOTION']),
  linePattern: z.enum(['SOLID', 'DASHED', 'ZIGZAG']).optional(),
  lineEnd: z.enum(['ARROW', 'BLOCK', 'NONE']).optional()
}).strict();

const PlayDiagramBaseSchema = z.object({
  diagramId: z.string().min(1).max(128),
  teamId: z.string().min(1).max(128),
  unit: UnitSchema,
  name: z.string().trim().min(1).max(128),
  tags: z.array(z.string().trim().min(1).max(40)).max(24),
  notes: z.string().max(4000),
  fieldZone: z.enum(PLAY_FIELD_ZONES).optional(),
  fieldHashProfile: z.enum(PLAY_FIELD_HASH_PROFILES).optional(),
  fieldPosition: z.object({
    side: z.enum(['ATTACK', 'DEFENSE']),
    yardline: z.number().int().min(1).max(50)
  }).strict().nullable().optional(),
  own: SideSchema,
  opponent: SideSchema,
  routes: z.array(RouteSchema).max(80),
  status: z.enum(['DRAFT', 'READY', 'ARCHIVED']),
  revision: z.number().int().nonnegative(),
  createdAt: z.string().optional(),
  updatedAt: z.string().optional(),
  authorId: z.string().optional()
}).strict();

export const PlayDiagramSchema = PlayDiagramBaseSchema.superRefine((value, context) => {
  const globalIds = [...value.own.players, ...value.opponent.players].map((player) => player.playerId);
  if (new Set(globalIds).size !== globalIds.length) {
    context.addIssue({ code: 'custom', path: ['own', 'players'], message: 'Player IDs must be unique across both sides.' });
  }
  for (const [sideName, side] of [['own', value.own], ['opponent', value.opponent]] as const) {
    const ids = side.players.map((player) => player.playerId);
    if (new Set(ids).size !== ids.length) {
      context.addIssue({ code: 'custom', path: [sideName, 'players'], message: 'Player IDs must be unique per side.' });
    }
  }
  if (value.status === 'READY') {
    const readiness = [value.own, value.opponent].every((side) => side.players.length === 11 &&
      side.players.every((player) => player.label.trim() && player.position.trim() &&
        player.x !== null && player.y !== null));
    if (!readiness) {
      context.addIssue({ code: 'custom', path: ['status'], message: 'A ready play requires eleven named players on both sides.' });
    }
  }
  for (const route of value.routes) {
    if (![...value.own.players, ...value.opponent.players].some((player) => player.playerId === route.playerId)) {
      context.addIssue({ code: 'custom', path: ['routes'], message: 'Route references a player outside this play.' });
    }
  }
});

const FormationTemplateBaseSchema = z.object({
  templateId: z.string().min(1).max(128),
  teamId: z.string().min(1).max(128),
  unit: UnitSchema,
  name: z.string().trim().min(1).max(128),
  orientation: z.enum(['NORMAL', 'MIRRORED']),
  side: SideSchema,
  source: z.string().trim().min(1).max(300),
  status: z.enum(['DRAFT', 'COACH_REVIEWED']),
  revision: z.number().int().nonnegative(),
  createdAt: z.string().optional(),
  updatedAt: z.string().optional(),
  authorId: z.string().optional()
}).strict();

export const FormationTemplateSchema = FormationTemplateBaseSchema.superRefine((value, context) => {
  if (value.side.players.length !== 11 || value.side.players.some((player) =>
    !player.label.trim() || !player.position.trim() || player.x === null || player.y === null
  )) {
    context.addIssue({ code: 'custom', path: ['side', 'players'], message: 'A reusable formation needs eleven named and positioned players.' });
  }
  if (new Set(value.side.players.map((player) => player.playerId)).size !== value.side.players.length) {
    context.addIssue({ code: 'custom', path: ['side', 'players'], message: 'Player IDs must be unique.' });
  }
});

const InstallItemSchema = z.object({
  itemId: z.string().min(1).max(128),
  diagramId: z.string().min(1).max(128),
  diagramRevision: z.number().int().positive(),
  sectionId: z.string().min(1).max(128),
  position: z.number().int().min(0).max(1000)
}).strict();

const PlayInstallBaseSchema = z.object({
  installId: z.string().min(1).max(128),
  teamId: z.string().min(1).max(128),
  name: z.string().trim().min(1).max(128),
  description: z.string().max(2000),
  sections: z.array(z.object({
    sectionId: z.string().min(1).max(128),
    name: z.string().trim().min(1).max(128)
  }).strict()).max(40),
  items: z.array(InstallItemSchema).max(200),
  status: z.enum(['DRAFT', 'READY', 'ARCHIVED']),
  revision: z.number().int().nonnegative(),
  createdAt: z.string().optional(),
  updatedAt: z.string().optional(),
  authorId: z.string().optional()
}).strict();

export const PlayInstallSchema = PlayInstallBaseSchema.superRefine((value, context) => {
  const sectionIds = new Set(value.sections.map((section) => section.sectionId));
  const itemIds = value.items.map((item) => item.itemId);
  const diagramIds = value.items.map((item) => item.diagramId);
  if (new Set(itemIds).size !== itemIds.length) {
    context.addIssue({ code: 'custom', path: ['items'], message: 'Install item IDs must be unique.' });
  }
  if (new Set(diagramIds).size !== diagramIds.length) {
    context.addIssue({ code: 'custom', path: ['items'], message: 'A play may appear only once in an install.' });
  }
  if (value.items.some((item) => !sectionIds.has(item.sectionId))) {
    context.addIssue({ code: 'custom', path: ['items'], message: 'Every install item must reference a section.' });
  }
});

export const PlayDiagramMutationSchema = PlayDiagramBaseSchema
  .omit({ diagramId: true, revision: true, createdAt: true, updatedAt: true, authorId: true })
  .extend({ expectedRevision: z.number().int().nonnegative() })
  .strict().superRefine((value, context) => {
    const ids = [...value.own.players, ...value.opponent.players].map((player) => player.playerId);
    if (new Set(ids).size !== ids.length) {
      context.addIssue({ code: 'custom', path: ['own', 'players'], message: 'Player IDs must be unique across both sides.' });
    }
    if (value.status === 'READY' && ![value.own, value.opponent].every((side) =>
      side.players.length === 11 && side.players.every((player) =>
        player.label.trim() && player.position.trim() && player.x !== null && player.y !== null)
    )) {
      context.addIssue({ code: 'custom', path: ['status'], message: 'A ready play requires eleven named players on both sides.' });
    }
    for (const route of value.routes) {
      if (!ids.includes(route.playerId)) {
        context.addIssue({ code: 'custom', path: ['routes'], message: 'Route references a player outside this play.' });
      }
    }
  });
export const FormationTemplateMutationSchema = FormationTemplateBaseSchema
  .omit({ templateId: true, revision: true, createdAt: true, updatedAt: true, authorId: true })
  .extend({ expectedRevision: z.number().int().nonnegative() })
  .strict().superRefine((value, context) => {
    if (value.side.players.length !== 11 || value.side.players.some((player) =>
      !player.label.trim() || !player.position.trim() || player.x === null || player.y === null
    )) {
      context.addIssue({ code: 'custom', path: ['side', 'players'], message: 'A reusable formation needs eleven named and positioned players.' });
    }
    if (new Set(value.side.players.map((player) => player.playerId)).size !== value.side.players.length) {
      context.addIssue({ code: 'custom', path: ['side', 'players'], message: 'Player IDs must be unique.' });
    }
  });
export const PlayInstallMutationSchema = PlayInstallBaseSchema
  .omit({ installId: true, revision: true, createdAt: true, updatedAt: true, authorId: true })
  .extend({ expectedRevision: z.number().int().nonnegative() })
  .strict().superRefine((value, context) => {
    const sectionIds = new Set(value.sections.map((section) => section.sectionId));
    const itemIds = value.items.map((item) => item.itemId);
    const diagramIds = value.items.map((item) => item.diagramId);
    if (new Set(itemIds).size !== itemIds.length) {
      context.addIssue({ code: 'custom', path: ['items'], message: 'Install item IDs must be unique.' });
    }
    if (new Set(diagramIds).size !== diagramIds.length) {
      context.addIssue({ code: 'custom', path: ['items'], message: 'A play may appear only once in an install.' });
    }
    if (value.items.some((item) => !sectionIds.has(item.sectionId))) {
      context.addIssue({ code: 'custom', path: ['items'], message: 'Every install item must reference a section.' });
    }
  });

export type PlayDiagramInput = z.infer<typeof PlayDiagramMutationSchema>;
export type FormationTemplateInput = z.infer<typeof FormationTemplateMutationSchema>;
export type PlayInstallInput = z.infer<typeof PlayInstallMutationSchema>;
