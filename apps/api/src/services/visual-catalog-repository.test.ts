import { randomUUID } from "node:crypto";
import { rm } from "node:fs/promises";
import path from "node:path";
import { afterAll, describe, expect, it, vi } from "vitest";
import * as odoo from "../lib/odoo-client.js";
import { getVisualCatalogProducts } from "./get-visual-catalog-products.js";
import { createVisualReleaseCandidate, getVisualReleaseCandidatePreviewDefinitionIds } from "./visual-release-repository.js";
import {
  visualDefinitionMutationSchema,
  type VisualDefinitionMutation,
} from "@repo/shared/schemas/visual-catalog";
import {
  applySleeveTabCalibrationToAllNeckDefinitions,
  getSharedSleeveTabCalibration,
  approveVisualDefinition,
  cloneVisualDefinition,
  createVisualDefinition,
  listVisualDefinitions,
  loadActiveVisualDefinitions,
  submitVisualDefinition,
  updateVisualDefinition,
} from "./visual-catalog-repository.js";

const dataDirectory = path.join(
  process.cwd(),
  ".visual-catalog-tests",
  randomUUID(),
);
const env = {
  VISUAL_CATALOG_BACKEND: "file",
  VISUAL_CATALOG_DATA_DIR: dataDirectory,
};
const actorEmail = "admin@la-roca.local";
const mutation: VisualDefinitionMutation = {
  displayName: "V - DIVIDIDO",
  slot: "neck",
  layer: "component",
  binding: {
    productTemplateIds: [6, 7],
    attributeId: 63,
    valueId: 334,
    sourceValueId: 562,
    attributeName: "Modelo de cuello",
    valueName: "V - DIVIDIDO",
  },
  activationConditions: [],
  selectedElementIds: ["neck"],
  elementPaints: {
    neck: { mode: "base_fill", visibilityConditions: [] },
  },
  placement: {
    targetWidth: 1080,
    targetHeight: 1350,
    x: 0,
    y: 0,
    scaleX: 1,
    scaleY: 1,
    rotation: 0,
    sleeveCalibration: {
      left: { x: -12, y: 5, scaleX: 1, scaleY: 1, rotation: 0 },
      right: { x: 9, y: -4, scaleX: 1, scaleY: 1, rotation: 0 },
    },
    sleeveTabCalibration: {
      left: { x: -7, y: 4, rotation: 12 },
      right: { x: 8, y: -3, rotation: -10 },
    },
  },
  referenceAssetSrc:
    "/assets/catalog/blusa-antifluido-t180/svg-clean/blouse-base-closed-no-collar.svg",
  originalSvg:
    '<svg xmlns="http://www.w3.org/2000/svg"><path id="neck" d="M0 0L20 20"/></svg>',
  normalizedSvg:
    '<svg xmlns="http://www.w3.org/2000/svg"><path data-vc-id="neck" d="M0 0L20 20"/></svg>',
  runtimeSvg:
    '<svg xmlns="http://www.w3.org/2000/svg"><path fill="__VC_BASE_COLOR__" d="M0 0L20 20"/></svg>',
};

afterAll(async () => {
  await rm(dataDirectory, { recursive: true, force: true });
});

describe("integridad de definiciones visuales", () => {
  it("recupera ENFERMERA UB para Uniforme sin alterar la versión aprobada de Blusa", async () => {
    const testEnv = { ...env, ODOO_DB: "prueba-alcance-561" };
    const name = "ENFERMERA UB";
    const source = await createVisualDefinition(testEnv, {
      ...mutation, displayName: name,
      binding: { ...mutation.binding, productTemplateIds: [5], attributeId: 145, valueId: 341, sourceValueId: 561, valueName: name },
    }, actorEmail);
    await submitVisualDefinition(testEnv, source.id, actorEmail);
    const original = await approveVisualDefinition(testEnv, source.id, actorEmail);
    const search = vi.spyOn(odoo, "odooSearchRead").mockImplementation(
      async (_env, model, _domain, _fields, _order, options) => {
        if (model === "product.template") {
          if (options?.offset === 1000) return [{ id: 7, name: "Uniforme" }];
          if (options?.offset) throw new Error("Página inesperada");
          return Array.from({ length: 1000 }, (_, index) => index === 0
            ? { id: 5, name: "Blusa" } : { id: 1000 + index, name: "Otro" });
        }
        if (model === "product.template.attribute.value") {
          return [
            { id: 341, name, attribute_id: [145, "Modelo de cuello"], product_attribute_value_id: [561, name], product_tmpl_id: [5, "Blusa"] },
            { id: 1163, name, attribute_id: [145, "Modelo de cuello"], product_attribute_value_id: [561, name], product_tmpl_id: [7, "Uniforme"] },
          ];
        }
        return [];
      },
    );
    const read = vi.spyOn(odoo, "odooRead").mockImplementation(async () => []);
    try {
      const { products } = await getVisualCatalogProducts(testEnv, { forceRefresh: true });
      expect(products.map(product => product.id)).toEqual([5, 7]);
      const draft = await cloneVisualDefinition(testEnv, original.id, actorEmail, true);
      expect(draft).toMatchObject({
        status: "draft", seriesId: original.seriesId, binding: { productTemplateIds: [5, 7], sourceValueId: 561 },
        originalSvg: original.originalSvg, normalizedSvg: original.normalizedSvg, runtimeSvg: original.runtimeSvg,
      });
      expect((await listVisualDefinitions(testEnv)).find(d => d.id === original.id))
        .toMatchObject({ status: "approved", binding: { productTemplateIds: [5] } });
      await submitVisualDefinition(testEnv, draft.id, actorEmail);
      const approved = await approveVisualDefinition(testEnv, draft.id, actorEmail);
      const candidate = await createVisualReleaseCandidate(testEnv, {
        displayName: "Cuello compartido", notes: "", changedDefinitionIds: [approved.id],
      }, await listVisualDefinitions(testEnv), actorEmail);
      const ids = await getVisualReleaseCandidatePreviewDefinitionIds(testEnv, candidate.id);
      for (const templateId of [5, 7]) {
        expect(await loadActiveVisualDefinitions(testEnv, templateId, undefined, ids))
          .toMatchObject([{ id: approved.id, runtimeSvg: original.runtimeSvg, binding: { productTemplateIds: [5, 7] } }]);
      }
      const total = (await listVisualDefinitions(testEnv)).length;
      search.mockImplementation(async () => []);
      await getVisualCatalogProducts(testEnv, { forceRefresh: true });
      await expect(cloneVisualDefinition(testEnv, original.id, actorEmail, true)).rejects.toThrow(/plantilla 7/);
      expect(await listVisualDefinitions(testEnv)).toHaveLength(total);
    } finally {
      search.mockRestore();
      read.mockRestore();
    }
  });

  it("acepta una definicion cuyos IDs y tokens son coherentes", () => {
    expect(visualDefinitionMutationSchema.safeParse(mutation).success).toBe(true);
  });

  it("permite una única variante automática de género para cuello o bolsillo", () => {
    const result = visualDefinitionMutationSchema.safeParse({
      ...mutation,
      activationConditions: [
        {
          attributeId: 142,
          attributeName: "Género",
          sourceValueIds: [531],
          valueNames: ["Hombre"],
        },
      ],
    });

    expect(result.success).toBe(true);
  });

  it("rechaza una regla de género amplia en cuello o bolsillo", () => {
    const result = visualDefinitionMutationSchema.safeParse({
      ...mutation,
      activationConditions: [
        {
          attributeId: 142,
          attributeName: "Género",
          sourceValueIds: [530, 531],
          valueNames: ["Mujer", "Hombre"],
        },
      ],
    });

    expect(result.success).toBe(false);
    expect(result.error?.issues.map((issue) => issue.message).join(" ")).toMatch(
      /única opción/i,
    );
  });

  it("rechaza elementos seleccionados ausentes o duplicados", () => {
    const missing = visualDefinitionMutationSchema.safeParse({
      ...mutation,
      selectedElementIds: ["neck", "missing"],
    });
    const duplicated = visualDefinitionMutationSchema.safeParse({
      ...mutation,
      selectedElementIds: ["neck", "neck"],
    });

    expect(missing.error?.issues.map((issue) => issue.message).join(" ")).toContain(
      "missing",
    );
    expect(
      duplicated.error?.issues.map((issue) => issue.message).join(" "),
    ).toMatch(/duplicados/i);
  });

  it("rechaza un runtime sin los tokens de vivo y visibilidad configurados", () => {
    const result = visualDefinitionMutationSchema.safeParse({
      ...mutation,
      elementPaints: {
        neck: {
          mode: "trim_stroke",
          trimSourceValueId: 9001,
          visibilityConditions: [
            {
              attributeId: 90,
              attributeName: "Seccion de vivo",
              sourceValueIds: [9001],
              valueNames: ["Cuello"],
            },
          ],
        },
      },
    });
    const messages = result.error?.issues.map((issue) => issue.message).join(" ");

    expect(messages).toContain("__VC_TRIM_STROKE_9001__");
    expect(messages).toContain("__VC_VISIBILITY_0__");
  });
});

describe("visual catalog repository", () => {
  it("propaga la calibración de presillas a definiciones de cuello existentes", async () => {
    const calibrationDirectory = path.join(
      process.cwd(),
      ".visual-catalog-tests",
      randomUUID(),
    );
    const calibrationEnv = {
      VISUAL_CATALOG_BACKEND: "file",
      VISUAL_CATALOG_DATA_DIR: calibrationDirectory,
    };

    try {
      const first = await createVisualDefinition(
        calibrationEnv,
        mutation,
        actorEmail,
      );
      const second = await createVisualDefinition(
        calibrationEnv,
        { ...mutation, displayName: "V - DIVIDIDO Hombre" },
        actorEmail,
      );
      for (const definition of [first, second]) {
        await submitVisualDefinition(calibrationEnv, definition.id, actorEmail);
        await approveVisualDefinition(calibrationEnv, definition.id, actorEmail);
      }
      const sleeveTabCalibration = {
        left: { x: 25, y: -18, rotation: 45 },
        right: { x: -14, y: 11, rotation: -30 },
      };

      const before = await listVisualDefinitions(calibrationEnv);

      const result = await applySleeveTabCalibrationToAllNeckDefinitions(
        calibrationEnv,
        sleeveTabCalibration,
        actorEmail,
      );

      expect(result.updatedDefinitionCount).toBe(2);
      expect(await listVisualDefinitions(calibrationEnv)).toEqual(before);
      expect(result.sleeveTabCalibration).toEqual(sleeveTabCalibration);
      expect(
        await getSharedSleeveTabCalibration(calibrationEnv),
      ).toEqual(sleeveTabCalibration);
      for (const id of [first.id, second.id]) {
        const [activeDefinition] = await loadActiveVisualDefinitions(
          calibrationEnv,
          7,
          [id],
        );
        expect(activeDefinition).toBeDefined();
        expect(
          activeDefinition?.placement?.sleeveTabCalibration,
        ).toEqual(sleeveTabCalibration);
      }
    } finally {
      await rm(calibrationDirectory, { recursive: true, force: true });
    }
  });

  it("aísla las presillas del borrador y aplica el ajuste global solo de forma explícita", async () => {
    const calibrationEnv = {
      VISUAL_CATALOG_BACKEND: "file",
      VISUAL_CATALOG_DATA_DIR: path.join(dataDirectory, randomUUID()),
    };
    const approve = async (id: string) => {
      await submitVisualDefinition(calibrationEnv, id, actorEmail);
      return await approveVisualDefinition(calibrationEnv, id, actorEmail);
    };
    const first = await approve((await createVisualDefinition(
      calibrationEnv, mutation, actorEmail,
    )).id);
    const second = await approve((await createVisualDefinition(
      calibrationEnv,
      { ...mutation, binding: { ...mutation.binding, sourceValueId: 595 } },
      actorEmail,
    )).id);
    const shared = await getSharedSleeveTabCalibration(calibrationEnv);
    const original = await loadActiveVisualDefinitions(calibrationEnv, 7, [first.id, second.id]);
    const draft = await cloneVisualDefinition(calibrationEnv, first.id, actorEmail);
    const local = { ...shared, left: { ...shared.left, rotation: 25 } };
    await updateVisualDefinition(calibrationEnv, draft.id, {
      ...mutation,
      placement: { ...draft.placement, sleeveTabCalibration: local },
    }, actorEmail);

    expect(await getSharedSleeveTabCalibration(calibrationEnv)).toEqual(shared);
    expect(await loadActiveVisualDefinitions(calibrationEnv, 7, [first.id, second.id])).toEqual(original);

    const approved = await approve(draft.id);
    const candidate = await loadActiveVisualDefinitions(calibrationEnv, 7, undefined, [approved.id, second.id]);
    expect(candidate.find((d) => d.id === approved.id)?.placement?.sleeveTabCalibration).toEqual(local);
    expect(candidate.find((d) => d.id === second.id)).toEqual(original.find((d) => d.id === second.id));

    const metadata = await listVisualDefinitions(calibrationEnv);
    const globalCalibration = { ...shared, left: { ...shared.left, rotation: 45 } };
    await applySleeveTabCalibrationToAllNeckDefinitions(calibrationEnv, globalCalibration, actorEmail);
    expect(await listVisualDefinitions(calibrationEnv)).toEqual(metadata);
    for (const definition of await loadActiveVisualDefinitions(calibrationEnv, 7, [approved.id, second.id])) {
      expect(definition.placement?.sleeveTabCalibration).toEqual(globalCalibration);
    }
  });

  it("aprueba versiones inmutables y permite resolverlas por release o por pedido", async () => {
    const created = await createVisualDefinition(env, mutation, actorEmail);
    expect(created.status).toBe("draft");
    expect(created.version).toBe(0);

    const submitted = await submitVisualDefinition(
      env,
      created.id,
      actorEmail,
    );
    expect(submitted.status).toBe("review");

    const firstApproved = await approveVisualDefinition(
      env,
      created.id,
      actorEmail,
    );
    expect(firstApproved.status).toBe("approved");
    expect(firstApproved.version).toBe(1);

    const activeForUniform = await loadActiveVisualDefinitions(env, 7);
    expect(activeForUniform).toEqual([]);

    const cloned = await cloneVisualDefinition(
      env,
      firstApproved.id,
      actorEmail,
    );
    expect(cloned.version).toBe(0);

    const updatedClone = await updateVisualDefinition(
      env,
      cloned.id,
      {
        ...mutation,
        displayName: "V - DIVIDIDO ajustado",
        binding: {
          ...mutation.binding,
          productTemplateIds: [7],
        },
      },
      actorEmail,
    );
    await submitVisualDefinition(env, updatedClone.id, actorEmail);
    const secondApproved = await approveVisualDefinition(
      env,
      updatedClone.id,
      actorEmail,
    );

    expect(secondApproved.version).toBe(2);
    expect(
      (await listVisualDefinitions(env)).find(
        (definition) => definition.id === firstApproved.id,
      )?.status,
    ).toBe("approved");
    expect(
      (await loadActiveVisualDefinitions(env, 7, undefined, [secondApproved.id])).map(
        (definition) => definition.id,
      ),
    ).toEqual([secondApproved.id]);
    expect(
      (
        await loadActiveVisualDefinitions(env, 7, [firstApproved.id])
      ).map((definition) => definition.id),
    ).toEqual([firstApproved.id]);
    expect(
      (await loadActiveVisualDefinitions(env, 7, [firstApproved.id]))[0]
        ?.placement?.sleeveCalibration,
    ).toEqual({
      left: { x: -12, y: 5, scaleX: 1, scaleY: 1, rotation: 0 },
      right: { x: 9, y: -4, scaleX: 1, scaleY: 1, rotation: 0 },
    });
    expect(
      (await loadActiveVisualDefinitions(env, 7, [firstApproved.id]))[0]
        ?.placement?.sleeveTabCalibration,
    ).toEqual({
      left: { x: -7, y: 4, rotation: 12 },
      right: { x: 8, y: -3, rotation: -10 },
    });
  });

  it("mantiene activas las definiciones del mismo valor cuando cambia la capa o la regla", async () => {
    const coexistenceDirectory = path.join(
      process.cwd(),
      ".visual-catalog-tests",
      randomUUID(),
    );
    const coexistenceEnv = {
      VISUAL_CATALOG_BACKEND: "file",
      VISUAL_CATALOG_DATA_DIR: coexistenceDirectory,
    };

    try {
      const baseDefinition = await createVisualDefinition(
        coexistenceEnv,
        {
          ...mutation,
          binding: {
            ...mutation.binding,
            productTemplateIds: [7],
          },
        },
        actorEmail,
      );
      await submitVisualDefinition(
        coexistenceEnv,
        baseDefinition.id,
        actorEmail,
      );
      const approvedBase = await approveVisualDefinition(
        coexistenceEnv,
        baseDefinition.id,
        actorEmail,
      );

      const conditionedDefinition = await createVisualDefinition(
        coexistenceEnv,
        {
          ...mutation,
          displayName: "V - DIVIDIDO condicionado",
          binding: {
            ...mutation.binding,
            productTemplateIds: [7],
          },
          activationConditions: [
            {
              attributeId: 157,
              attributeName: "Seccion de vivo",
              sourceValueIds: [1979],
              valueNames: ["Cuello"],
            },
          ],
        },
        actorEmail,
      );
      await submitVisualDefinition(
        coexistenceEnv,
        conditionedDefinition.id,
        actorEmail,
      );
      const approvedConditioned = await approveVisualDefinition(
        coexistenceEnv,
        conditionedDefinition.id,
        actorEmail,
      );

      const accentDefinition = await createVisualDefinition(
        coexistenceEnv,
        {
          ...mutation,
          displayName: "V - DIVIDIDO acento",
          layer: "accent",
          binding: {
            ...mutation.binding,
            productTemplateIds: [7],
          },
        },
        actorEmail,
      );
      await submitVisualDefinition(
        coexistenceEnv,
        accentDefinition.id,
        actorEmail,
      );
      const approvedAccent = await approveVisualDefinition(
        coexistenceEnv,
        accentDefinition.id,
        actorEmail,
      );

      expect(
        new Set(
          (await loadActiveVisualDefinitions(
            coexistenceEnv,
            7,
            undefined,
            [approvedBase.id, approvedConditioned.id, approvedAccent.id],
          )).map(
            (definition) => definition.id,
          ),
        ),
      ).toEqual(
        new Set([
          approvedBase.id,
          approvedConditioned.id,
          approvedAccent.id,
        ]),
      );
    } finally {
      await rm(coexistenceDirectory, { recursive: true, force: true });
    }
  });
});
