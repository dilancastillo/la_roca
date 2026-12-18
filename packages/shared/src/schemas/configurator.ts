import { z } from "zod";
import { activeVisualDefinitionSchema, sleeveTabCalibrationSchema } from "./visual-catalog.js";

export const configuratorValueSchema = z.object({
  id: z.number(),
  sourceValueId: z.number().optional(),
  odooSourceValueId: z.number().optional(),
  name: z.string().min(1),
  attributeId: z.number(),
  attributeName: z.string().min(1),
  colorHex: z.string().regex(/^#(?:[0-9a-fA-F]{3}){1,2}$/).optional(),
  optionImageSrc: z.string().min(1).optional(),
  allowsCustomValue: z.boolean().optional(),
});

export const configuratorAttributeSchema = z.object({
  id: z.number(),
  odooAttributeId: z.number().optional(),
  name: z.string().min(1),
  displayType: z.enum([
    "color",
    "image",
    "option",
    "select",
    "multi",
    "radio",
    "unknown",
  ]),
  selectionMode: z.enum(["single", "multiple"]),
  variantMode: z.enum(["variant", "no_variant", "dynamic", "unknown"]),
  values: z.array(configuratorValueSchema),
});

export const exclusionRuleSchema = z.object({
  sourceValueId: z.number(),
  excludedValueId: z.number(),
});

export const configuratorStatusSchema = z.object({
  orderState: z.string().min(1),
  canEdit: z.boolean(),
  isLocked: z.boolean(),
  version: z.number().int().nonnegative(),
  generatedAt: z.string().datetime().nullable(),
});

// Only the laboratory needs these references. They are not assets to render or pin.
export const laboratoryNeckChangeSchema = activeVisualDefinitionSchema.pick({
  id: true, displayName: true, version: true, binding: true, activationConditions: true,
});

export const configuratorSessionSchema = z.object({
  saleOrderLineId: z.number(),
  saleOrderId: z.number(),
  orderName: z.string().min(1),
  productId: z.number(),
  productTemplateId: z.number(),
  productName: z.string().min(1),
  graphicManifestKey: z.string().min(1),
  attributes: z.array(configuratorAttributeSchema),
  selectedValueIds: z.record(z.string(), z.array(z.number())),
  customValuesByValueId: z.record(z.string(), z.string()).optional(),
  exclusions: z.array(exclusionRuleSchema),
  status: configuratorStatusSchema,
  existingDesignBase64: z.string().min(1).nullable().optional(),
  existingLogoAttachments: z.array(
    z.object({
      placementValueId: z.number().int().positive(),
      placementLabel: z.string().min(1).max(140),
      filename: z.string().min(1).max(140),
      mimeType: z.string().min(1).max(120),
      dataBase64: z.string().min(1),
    }),
  ).optional(),
  warnings: z.array(z.string()).default([]),
  visualDefinitions: z.array(activeVisualDefinitionSchema).optional(),
  laboratoryNeckChanges: z.array(laboratoryNeckChangeSchema).optional(),
  sharedSleeveTabCalibration: sleeveTabCalibrationSchema.optional(),
  visualReleaseId: z.string().uuid().nullable().optional(),
  visualReleaseNumber: z.number().int().positive().nullable().optional(),
});

export type ConfiguratorSession = z.infer<typeof configuratorSessionSchema>;

export const uploadedAttachmentSchema = z.object({
  filename: z.string().min(1).max(140),
  mimeType: z.string().min(1).max(120),
  dataBase64: z.string().min(1),
});

export const logoAttachmentSchema = uploadedAttachmentSchema.extend({
  placementValueId: z.number().int().positive(),
  placementLabel: z.string().min(1).max(140),
});

export type UploadedAttachment = z.infer<typeof uploadedAttachmentSchema>;

export const saveDesignRequestSchema = z.object({
  saleOrderLineId: z.number(),
  filename: z.string().min(1).max(140),
  imageBase64: z.string().min(1),
  additionalImages: z
    .array(
      z.object({
        filename: z.string().min(1).max(140),
        imageBase64: z.string().min(1),
      }),
    )
    .optional(),
  selectedValueIds: z.record(z.string(), z.array(z.number())),
  customValuesByValueId: z.record(z.string(), z.string()).optional(),
  logoAttachments: z
    .array(logoAttachmentSchema)
    .max(3, "Solo se permiten hasta tres imágenes de logo.")
    .superRefine((attachments, context) => {
      const placementIds = new Set<number>();

      attachments.forEach((attachment, index) => {
        if (placementIds.has(attachment.placementValueId)) {
          context.addIssue({
            code: "custom",
            path: [index, "placementValueId"],
            message: "Cada ubicación de logo solo puede tener una imagen.",
          });
        }
        placementIds.add(attachment.placementValueId);
      });
    })
    .optional(),
});

export type SaveDesignRequest = z.infer<typeof saveDesignRequestSchema>;

export const appUserSchema = z.object({
  email: z.string().email(),
  name: z.string().min(1),
  isAdmin: z.boolean().optional(),
  canEditVisualCatalog: z.boolean().optional(),
  isVisualCatalogEditorOnly: z.boolean().optional(),
  canPublishVisualCatalog: z.boolean().optional(),
});

export const authSessionSchema = z.object({
  user: appUserSchema,
});

export type AppUser = z.infer<typeof appUserSchema>;

export const loginRequestSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8).max(120),
});

export type LoginRequest = z.infer<typeof loginRequestSchema>;
