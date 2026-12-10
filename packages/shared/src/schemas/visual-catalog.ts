import { z } from "zod";

export const VISUAL_CATALOG_SVG_MAX_BYTES = 800_000;
export const VISUAL_CATALOG_MUTATION_MAX_BYTES = 3_500_000;
const isoDatetimeSchema = z.string().datetime({ offset: true });

function getUtf8ByteLength(value: string) {
  return new TextEncoder().encode(value).byteLength;
}

const visualCatalogSvgSchema = z
  .string()
  .min(1)
  .max(VISUAL_CATALOG_SVG_MAX_BYTES)
  .refine(
    (svg) => getUtf8ByteLength(svg) <= VISUAL_CATALOG_SVG_MAX_BYTES,
    "El SVG supera el limite de 800 KB.",
  );

export const visualSlotSchema = z.enum(["neck", "lower_pocket", "boot"]);
export type VisualSlot = z.infer<typeof visualSlotSchema>;

// El modo queda serializado en el SVG runtime para que cada versión y release
// conserve su decisión de composición sin requerir una migración de metadatos.
export const visualRenderModeSchema = z.enum(["overlay", "replace_base"]);
export type VisualRenderMode = z.infer<typeof visualRenderModeSchema>;

export const visualDefinitionStatusSchema = z.enum([
  "draft",
  "review",
  "approved",
  "published",
  "archived",
]);
export type VisualDefinitionStatus = z.infer<
  typeof visualDefinitionStatusSchema
>;

export const visualLayerSchema = z.enum([
  "structure",
  "component",
  "detail",
  "accent",
]);
export type VisualLayer = z.infer<typeof visualLayerSchema>;

export const visualActivationConditionSchema = z.object({
  attributeId: z.number().int().positive(),
  attributeName: z.string().min(1).max(180),
  sourceValueIds: z.array(z.number().int().positive()).min(1),
  valueNames: z.array(z.string().min(1).max(180)).default([]),
});
export type VisualActivationCondition = z.infer<
  typeof visualActivationConditionSchema
>;

export const visualElementPaintModeSchema = z.enum([
  "preserve",
  "base_fill",
  "base_stroke",
  "trim_fill",
  "trim_stroke",
  "outline",
]);
export type VisualElementPaintMode = z.infer<
  typeof visualElementPaintModeSchema
>;

export const visualElementPaintSchema = z.object({
  mode: visualElementPaintModeSchema,
  trimSourceValueId: z.number().int().positive().optional(),
  visibilityConditions: z
    .array(visualActivationConditionSchema)
    .default([]),
});
export type VisualElementPaint = z.infer<typeof visualElementPaintSchema>;

/** Ajuste compartido de las presillas sobre la geometría original del SVG. */
export const sleeveTabCalibrationSchema = z.object({
  left: z.object({
    x: z.number().finite().default(0),
    y: z.number().finite().default(0),
    rotation: z.number().finite().min(-360).max(360).default(0),
  }).default({ x: 0, y: 0, rotation: 0 }),
  right: z.object({
    x: z.number().finite().default(0),
    y: z.number().finite().default(0),
    rotation: z.number().finite().min(-360).max(360).default(0),
  }).default({ x: 0, y: 0, rotation: 0 }),
});
export type SleeveTabCalibration = z.infer<typeof sleeveTabCalibrationSchema>;

export const visualPlacementSchema = z.object({
  targetWidth: z.number().positive().default(1080),
  targetHeight: z.number().positive().default(1350),
  x: z.number().finite().default(0),
  y: z.number().finite().default(0),
  scaleX: z
    .number()
    .finite()
    .refine((value) => value !== 0, "La escala horizontal no puede ser cero.")
    .default(1),
  scaleY: z
    .number()
    .finite()
    .refine((value) => value !== 0, "La escala vertical no puede ser cero.")
    .default(1),
  rotation: z.number().finite().default(0),
  /**
   * Ajuste fino de los vivos de manga de un cuello. Se guarda con la versión
   * del componente, nunca con una cotización, para que laboratorio y
   * publicación compongan exactamente el mismo modelo histórico.
   */
  sleeveCalibration: z
    .object({
      left: z.object({
        x: z.number().finite().default(0),
        y: z.number().finite().default(0),
        scaleX: z.number().finite().min(0.25).max(2).default(1),
        scaleY: z.number().finite().min(0.25).max(2).default(1),
        rotation: z.number().finite().min(-180).max(180).default(0),
      }).default({ x: 0, y: 0, scaleX: 1, scaleY: 1, rotation: 0 }),
      right: z.object({
        x: z.number().finite().default(0),
        y: z.number().finite().default(0),
        scaleX: z.number().finite().min(0.25).max(2).default(1),
        scaleY: z.number().finite().min(0.25).max(2).default(1),
        rotation: z.number().finite().min(-180).max(180).default(0),
      }).default({ x: 0, y: 0, scaleX: 1, scaleY: 1, rotation: 0 }),
    })
    .optional(),
  /**
   * Ajuste visual de las presillas de manga. Igual que los vivos de manga,
   * pertenece a la versión del cuello para que editor, laboratorio y
   * publicación compartan exactamente la misma geometría.
   */
  sleeveTabCalibration: sleeveTabCalibrationSchema.optional(),
  sleeveTabCalibrationRevision: z.string().min(1).nullable().optional(),
});
export type VisualPlacement = z.infer<typeof visualPlacementSchema>;

/** Solicitud administrativa para compartir la calibración de presillas. */
export const sleeveTabCalibrationApplySchema = z.object({
  sleeveTabCalibration: sleeveTabCalibrationSchema,
});
export type SleeveTabCalibrationApply = z.infer<
  typeof sleeveTabCalibrationApplySchema
>;

export const sleeveTabCalibrationApplyResultSchema = z.object({
  updatedDefinitionCount: z.number().int().nonnegative(),
  sleeveTabCalibration: sleeveTabCalibrationSchema,
});

export const visualOdooBindingSchema = z.object({
  productTemplateIds: z.array(z.number().int().positive()).min(1),
  attributeId: z.number().int().positive(),
  valueId: z.number().int().positive(),
  sourceValueId: z.number().int().positive().optional(),
  attributeName: z.string().min(1).max(180),
  valueName: z.string().min(1).max(180),
});
export type VisualOdooBinding = z.infer<typeof visualOdooBindingSchema>;

const visualDefinitionMetadataShape = {
  id: z.string().uuid(),
  seriesId: z.string().uuid(),
  version: z.number().int().nonnegative(),
  displayName: z.string().min(1).max(180),
  slot: visualSlotSchema,
  layer: visualLayerSchema.default("component"),
  status: visualDefinitionStatusSchema,
  binding: visualOdooBindingSchema,
  activationConditions: z
    .array(visualActivationConditionSchema)
    .default([]),
  selectedElementIds: z.array(z.string().min(1).max(180)),
  elementPaints: z.record(z.string(), visualElementPaintSchema),
  placement: visualPlacementSchema,
  referenceAssetSrc: z.string().min(1).max(500),
  createdBy: z.string().email(),
  approvedBy: z.string().email().nullable(),
  createdAt: isoDatetimeSchema,
  updatedAt: isoDatetimeSchema,
  submittedAt: isoDatetimeSchema.nullable(),
  publishedAt: isoDatetimeSchema.nullable(),
} as const;

export const visualDefinitionSummarySchema = z.object(
  visualDefinitionMetadataShape,
);
export type VisualDefinitionSummary = z.infer<
  typeof visualDefinitionSummarySchema
>;

type VisualDefinitionIdentity = Pick<
  VisualDefinitionSummary,
  "slot" | "layer" | "binding" | "activationConditions"
>;

export function getVisualDefinitionIdentityKey(definition: VisualDefinitionIdentity) {
  const conditions = definition.activationConditions
    .map((condition) => ({
      attributeId: condition.attributeId,
      sourceValueIds: [...condition.sourceValueIds].sort((a, b) => a - b),
    }))
    .sort((a, b) =>
      a.attributeId - b.attributeId ||
      JSON.stringify(a.sourceValueIds).localeCompare(JSON.stringify(b.sourceValueIds)),
    );

  return JSON.stringify([
    definition.slot,
    definition.layer,
    definition.binding.attributeId,
    definition.binding.sourceValueId ?? definition.binding.valueId,
    conditions,
  ]);
}

export function hasSameVisualDefinitionIdentity(
  left: VisualDefinitionIdentity,
  right: VisualDefinitionIdentity,
) {
  return getVisualDefinitionIdentityKey(left) === getVisualDefinitionIdentityKey(right);
}

export const visualDefinitionSchema = visualDefinitionSummarySchema.extend({
  originalSvg: z.string().min(1),
  normalizedSvg: z.string().min(1),
  runtimeSvg: z.string().min(1),
});
export type VisualDefinition = z.infer<typeof visualDefinitionSchema>;

function escapeXmlAttribute(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll('"', "&quot;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

function countOccurrences(value: string, fragment: string) {
  return value.split(fragment).length - 1;
}

function getExpectedRuntimeTokens(
  selectedElementIds: string[],
  elementPaints: Record<string, VisualElementPaint>,
) {
  const tokens = new Map<string, number>();
  const addToken = (token: string) => {
    tokens.set(token, (tokens.get(token) ?? 0) + 1);
  };

  selectedElementIds.forEach((elementId, index) => {
    const paint = elementPaints[elementId];

    if (!paint) {
      return;
    }

    if (paint.visibilityConditions.length > 0) {
      addToken(`__VC_VISIBILITY_${index}__`);
    }

    if (paint.mode === "base_fill" || paint.mode === "base_stroke") {
      addToken("__VC_BASE_COLOR__");
    } else if (paint.mode === "outline") {
      addToken("__VC_OUTLINE_COLOR__");
    } else if (
      (paint.mode === "trim_fill" || paint.mode === "trim_stroke") &&
      paint.trimSourceValueId !== undefined
    ) {
      const property = paint.mode === "trim_fill" ? "FILL" : "STROKE";
      addToken(`__VC_TRIM_${property}_${paint.trimSourceValueId}__`);
    }
  });

  return tokens;
}

export const visualDefinitionMutationSchema = z
  .object({
    displayName: z.string().min(1).max(180),
    slot: visualSlotSchema,
    layer: visualLayerSchema.default("component"),
    binding: visualOdooBindingSchema,
    activationConditions: z
      .array(visualActivationConditionSchema)
      .default([]),
    selectedElementIds: z.array(z.string().min(1).max(180)).min(1),
    elementPaints: z.record(z.string(), visualElementPaintSchema),
    placement: visualPlacementSchema,
    referenceAssetSrc: z.string().min(1).max(500),
    originalSvg: visualCatalogSvgSchema,
    normalizedSvg: visualCatalogSvgSchema,
    runtimeSvg: visualCatalogSvgSchema,
  })
  .superRefine((mutation, context) => {
    const payloadBytes = getUtf8ByteLength(JSON.stringify(mutation));

    if (payloadBytes > VISUAL_CATALOG_MUTATION_MAX_BYTES) {
      context.addIssue({
        code: "custom",
        message:
          "La definicion completa supera el limite seguro de 3.5 MB para Vercel.",
      });
    }

    // Cuellos y bolsillos inferiores usan una variante automática por
    // silueta. Aceptar Mujer y Hombre dentro de la misma condición los vuelve
    // indistinguibles de una definición neutral y permite que se superpongan
    // revisiones históricas. Las reglas manuales siguen disponibles para los
    // demás atributos.
    if (mutation.slot === "neck" || mutation.slot === "lower_pocket") {
      const genderConditions = mutation.activationConditions.filter(
        (condition) =>
          condition.attributeName
            .normalize("NFD")
            .replace(/\p{Diacritic}/gu, "")
            .trim()
            .toLowerCase() === "genero",
      );

      if (
        genderConditions.length > 1 ||
        genderConditions.some(
          (condition) => condition.sourceValueIds.length !== 1,
        )
      ) {
        context.addIssue({
          code: "custom",
          path: ["activationConditions"],
          message:
            "El género de un cuello o bolsillo inferior se determina automáticamente por la silueta y debe tener una única opción.",
        });
      }
    }

    const selectedIds = new Set(mutation.selectedElementIds);

    const requestsBaseReplacement =
      /<svg\b[^>]*\bdata-vc-render-mode=(?:"replace-base"|'replace-base')/i.test(
        mutation.runtimeSvg,
      );
    if (requestsBaseReplacement && mutation.slot !== "neck") {
      context.addIssue({
        code: "custom",
        path: ["runtimeSvg"],
        message:
          "Solo un cuello puede reemplazar la silueta base; bolsillos y botas se componen como capas.",
      });
    }

    if (selectedIds.size !== mutation.selectedElementIds.length) {
      context.addIssue({
        code: "custom",
        path: ["selectedElementIds"],
        message: "Los elementos seleccionados no pueden contener IDs duplicados.",
      });
    }

    for (const elementId of selectedIds) {
      const marker = `data-vc-id="${escapeXmlAttribute(elementId)}"`;
      const occurrences = countOccurrences(mutation.normalizedSvg, marker);

      if (occurrences === 0) {
        context.addIssue({
          code: "custom",
          path: ["selectedElementIds"],
          message: `El elemento seleccionado ${elementId} no existe en normalizedSvg.`,
        });
      } else if (occurrences > 1) {
        context.addIssue({
          code: "custom",
          path: ["normalizedSvg"],
          message: `El ID visual ${elementId} esta duplicado en normalizedSvg.`,
        });
      }
    }

    const stalePaintIds = Object.keys(mutation.elementPaints).filter(
      (elementId) => !selectedIds.has(elementId),
    );

    if (stalePaintIds.length > 0) {
      context.addIssue({
        code: "custom",
        path: ["elementPaints"],
        message: `Hay pinturas vinculadas a elementos no seleccionados: ${stalePaintIds.join(", ")}.`,
      });
    }

    const expectedTokens = getExpectedRuntimeTokens(
      mutation.selectedElementIds,
      mutation.elementPaints,
    );

    for (const [token, expectedOccurrences] of expectedTokens) {
      const actualOccurrences = countOccurrences(mutation.runtimeSvg, token);

      // Un path compuesto puede dividirse en varias áreas visibles; se exige
      // que no falte ningún token, pero se permiten ocurrencias adicionales.
      if (actualOccurrences < expectedOccurrences) {
        context.addIssue({
          code: "custom",
          path: ["runtimeSvg"],
          message: `runtimeSvg debe contener al menos ${expectedOccurrences} ocurrencia(s) de ${token}; contiene ${actualOccurrences}.`,
        });
      }
    }
  });
export type VisualDefinitionMutation = z.infer<
  typeof visualDefinitionMutationSchema
>;

export const visualDefinitionListSchema = z.object({
  definitions: z.array(visualDefinitionSummarySchema),
});

export const activeVisualDefinitionSchema = z.object({
  id: z.string().uuid(),
  seriesId: z.string().uuid(),
  version: z.number().int().positive(),
  displayName: z.string().min(1),
  slot: visualSlotSchema,
  layer: visualLayerSchema.default("component"),
  binding: visualOdooBindingSchema,
  activationConditions: z
    .array(visualActivationConditionSchema)
    .default([]),
  selectedElementIds: z.array(z.string().min(1).max(180)).default([]),
  elementPaints: z
    .record(z.string(), visualElementPaintSchema)
    .default({}),
  // Las definiciones activas anteriores a la calibración no traen placement.
  // Se conserva opcional para poder renderizarlas sin migración; el runtime
  // aplica la colocación neutra en ese caso.
  placement: visualPlacementSchema.optional(),
  runtimeSvg: z.string().min(1),
});
export type ActiveVisualDefinition = z.infer<
  typeof activeVisualDefinitionSchema
>;

export const visualDefinitionTransitionResultSchema = z.object({
  definition: visualDefinitionSchema,
});

export const visualCatalogAuditEventSchema = z.object({
  id: z.string().uuid(),
  definitionId: z.string().uuid(),
  action: z.enum([
    "created",
    "updated",
    "submitted",
    "approved",
    "published",
    "archived",
    "cloned",
  ]),
  actorEmail: z.string().email(),
  createdAt: isoDatetimeSchema,
  details: z.record(z.string(), z.unknown()).default({}),
});
export type VisualCatalogAuditEvent = z.infer<
  typeof visualCatalogAuditEventSchema
>;

export const visualCatalogAuditListSchema = z.object({
  events: z.array(visualCatalogAuditEventSchema),
});

export const visualCatalogProductFamilySchema = z.enum([
  "blouse",
  "pants",
  "uniform",
]);
export type VisualCatalogProductFamily = z.infer<
  typeof visualCatalogProductFamilySchema
>;

export const visualCatalogOdooValueSchema = z.object({
  id: z.number().int().positive(),
  sourceValueId: z.number().int().positive(),
  name: z.string().min(1),
  sequence: z.number().finite(),
  excludedValueIds: z.array(z.number().int().positive()).default([]),
});
export type VisualCatalogOdooValue = z.infer<
  typeof visualCatalogOdooValueSchema
>;

export const visualCatalogOdooAttributeSchema = z.object({
  id: z.number().int().positive(),
  name: z.string().min(1),
  sequence: z.number().finite(),
  values: z.array(visualCatalogOdooValueSchema),
});
export type VisualCatalogOdooAttribute = z.infer<
  typeof visualCatalogOdooAttributeSchema
>;

export const visualCatalogProductSchema = z.object({
  id: z.number().int().positive(),
  name: z.string().min(1),
  family: visualCatalogProductFamilySchema,
  attributes: z.array(visualCatalogOdooAttributeSchema),
  warnings: z.array(z.string()).default([]),
});
export type VisualCatalogProduct = z.infer<
  typeof visualCatalogProductSchema
>;

export const visualCatalogProductListSchema = z.object({
  products: z.array(visualCatalogProductSchema),
  refreshedAt: isoDatetimeSchema,
});

export const visualReleaseStatusSchema = z.enum([
  "candidate",
  "review",
  "approved",
  "active",
  "retired",
]);
export type VisualReleaseStatus = z.infer<typeof visualReleaseStatusSchema>;

export const visualReleaseChecklistSchema = z.object({
  odooReferences: z.boolean().default(false),
  combinations: z.boolean().default(false),
  colorsAndTrims: z.boolean().default(false),
  placement: z.boolean().default(false),
  productFamilies: z.boolean().default(false),
  browserRender: z.boolean().default(false),
  savedRender: z.boolean().default(false),
  comparison: z.boolean().default(false),
  noDuplicates: z.boolean().default(false),
});
export type VisualReleaseChecklist = z.infer<
  typeof visualReleaseChecklistSchema
>;

export const visualReleaseSchema = z.object({
  id: z.string().uuid(),
  number: z.number().int().positive(),
  displayName: z.string().min(1).max(180),
  notes: z.string().max(2_000).default(""),
  status: visualReleaseStatusSchema,
  definitionIds: z.array(z.string().uuid()),
  changedDefinitionIds: z.array(z.string().uuid()).min(1),
  baselineDefinitionIds: z.array(z.string().uuid()),
  baseReleaseId: z.string().uuid().nullable(),
  checklist: visualReleaseChecklistSchema,
  createdBy: z.string().email(),
  approvedBy: z.string().email().nullable(),
  publishedBy: z.string().email().nullable(),
  createdAt: isoDatetimeSchema,
  updatedAt: isoDatetimeSchema,
  submittedAt: isoDatetimeSchema.nullable(),
  approvedAt: isoDatetimeSchema.nullable(),
  publishedAt: isoDatetimeSchema.nullable(),
});
export type VisualRelease = z.infer<typeof visualReleaseSchema>;

export const visualReleaseCreateSchema = z.object({
  displayName: z.string().min(1).max(180),
  notes: z.string().max(2_000).default(""),
  changedDefinitionIds: z.array(z.string().uuid()).min(1),
});
export type VisualReleaseCreate = z.infer<typeof visualReleaseCreateSchema>;

export const visualReleaseChecklistMutationSchema = z.object({
  checklist: visualReleaseChecklistSchema,
});

export const visualReleaseListSchema = z.object({
  releases: z.array(visualReleaseSchema),
  activeReleaseId: z.string().uuid().nullable(),
});

export const visualReleaseTransitionResultSchema = z.object({
  release: visualReleaseSchema,
});

export const visualReleaseScenarioSchema = z.object({
  id: z.string().uuid(),
  releaseId: z.string().uuid(),
  saleOrderLineId: z.number().int().positive(),
  displayName: z.string().min(1).max(180),
  selectedValueIds: z.record(z.string(), z.array(z.number())),
  customValuesByValueId: z.record(z.string(), z.string()).default({}),
  createdBy: z.string().email(),
  createdAt: isoDatetimeSchema,
  updatedAt: isoDatetimeSchema,
});
export type VisualReleaseScenario = z.infer<
  typeof visualReleaseScenarioSchema
>;

export const visualReleaseScenarioMutationSchema = z.object({
  displayName: z.string().min(1).max(180),
  saleOrderLineId: z.number().int().positive(),
  selectedValueIds: z.record(z.string(), z.array(z.number())),
  customValuesByValueId: z.record(z.string(), z.string()).default({}),
});

export const visualReleaseScenarioListSchema = z.object({
  scenarios: z.array(visualReleaseScenarioSchema),
});

export const visualReleaseAuditEventSchema = z.object({
  id: z.string().uuid(),
  releaseId: z.string().uuid(),
  action: z.enum([
    "created",
    "checklist_updated",
    "submitted",
    "approved",
    "published",
    "restored",
    "scenario_saved",
  ]),
  actorEmail: z.string().email(),
  createdAt: isoDatetimeSchema,
  details: z.record(z.string(), z.unknown()).default({}),
});
export type VisualReleaseAuditEvent = z.infer<
  typeof visualReleaseAuditEventSchema
>;

export const visualReleaseAuditListSchema = z.object({
  events: z.array(visualReleaseAuditEventSchema),
});
