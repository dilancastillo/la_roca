import type { ConfiguratorSession } from "@repo/shared/schemas/configurator";
import { CONFIGURATOR_ATTRIBUTE_IDS, getDefaultBootTypeValueId, isBootTypeAttribute, isNeckModelAttribute } from "@repo/shared/configurator-id-rules";
import {
  getPantsKneePatchModelBySourceValueId,
  getPantsKneePatchTypeBySourceValueId,
  isPantsKneePatchTypeAllowedForModel,
  PANTS_KNEE_PATCH_ATTRIBUTE_IDS,
} from "@repo/shared/pants-knee-patch-rules";

function cloneSelectedValueIds(selectedValueIds: Record<string, number[]>) {
  return Object.fromEntries(
    Object.entries(selectedValueIds).map(([attributeId, valueIds]) => [
      attributeId,
      [...valueIds],
    ]),
  );
}

function buildValueAttributeMap(session: ConfiguratorSession) {
  const valueAttributeMap = new Map<number, number>();

  for (const attribute of session.attributes) {
    for (const value of attribute.values) {
      valueAttributeMap.set(value.id, attribute.id);
    }
  }

  return valueAttributeMap;
}

function selectedSet(selectedValueIds: Record<string, number[]>) {
  return new Set(Object.values(selectedValueIds).flatMap((valueIds) => valueIds));
}

function removeSelectedValue(
  selectedValueIds: Record<string, number[]>,
  valueId: number,
  valueAttributeMap: Map<number, number>,
) {
  const attributeId = valueAttributeMap.get(valueId);

  if (attributeId !== undefined) {
    const key = String(attributeId);
    selectedValueIds[key] = (selectedValueIds[key] ?? []).filter(
      (selectedValueId) => selectedValueId !== valueId,
    );
    return;
  }

  for (const key of Object.keys(selectedValueIds)) {
    selectedValueIds[key] = (selectedValueIds[key] ?? []).filter(
      (selectedValueId) => selectedValueId !== valueId,
    );
  }
}

function conflictsWithCurrentSelection(
  valueId: number,
  selected: Set<number>,
  exclusions: ConfiguratorSession["exclusions"],
) {
  return exclusions.some(
    (rule) =>
      (rule.sourceValueId === valueId && selected.has(rule.excludedValueId)) ||
      (rule.excludedValueId === valueId && selected.has(rule.sourceValueId)),
  );
}

function normalizeText(value: string) {
  return value
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .trim()
    .toLowerCase();
}

function isPantsSizeAttribute(attribute: ConfiguratorSession["attributes"][number]) {
  const name = normalizeText(attribute.name);
  return name.includes("talla") && name.includes("pantalon");
}

function isLowerPocketModelAttribute(
  attribute: ConfiguratorSession["attributes"][number],
) {
  const name = normalizeText(attribute.name);
  return [CONFIGURATOR_ATTRIBUTE_IDS.lowerPocketModel, 70].includes(attribute.id) ||
    (name.includes("modelo") && name.includes("bolsillo") && name.includes("inferior"));
}

function isUnselectedOption(optionName: string) {
  return normalizeText(optionName) === "sin seleccion";
}

function requiresAdvisorSelection(attribute: ConfiguratorSession["attributes"][number]) {
  const name = normalizeText(attribute.name);
  const ids: number[] = [CONFIGURATOR_ATTRIBUTE_IDS.baseColor, CONFIGURATOR_ATTRIBUTE_IDS.blouseSize, CONFIGURATOR_ATTRIBUTE_IDS.pantsSize, CONFIGURATOR_ATTRIBUTE_IDS.lowerPocketModel, CONFIGURATOR_ATTRIBUTE_IDS.bootLength, CONFIGURATOR_ATTRIBUTE_IDS.bootWidth, 70];
  return ids.includes(attribute.id) || name === "color" ||
    (name.includes("color") && !name.includes("vivo") && !name.includes("texto")) ||
    name.includes("talla") || isNeckModelAttribute(attribute.id, attribute.name) ||
    isLowerPocketModelAttribute(attribute) ||
    name === "largo bota" || name === "ancho bota";
}

function isPlaceholderOption(
  attribute: ConfiguratorSession["attributes"][number],
  optionName: string,
) {
  // Para Talla pantalón, Odoo usa literalmente "Sin selección" como una
  // variante comercial válida. No es el placeholder genérico que se debe
  // sustituir en otros atributos simples.
  if (isPantsSizeAttribute(attribute) && normalizeText(optionName) === "sin seleccion") {
    return false;
  }

  return ["sin seleccion", "seleccione"].includes(normalizeText(optionName));
}

function getKneePatchModelForTypeAttribute(
  session: ConfiguratorSession,
  attributeId: number,
  selectedValueIds: Record<string, number[]>,
) {
  const modelAttributeId = attributeId === PANTS_KNEE_PATCH_ATTRIBUTE_IDS.rightType
    ? PANTS_KNEE_PATCH_ATTRIBUTE_IDS.rightModel
    : attributeId === PANTS_KNEE_PATCH_ATTRIBUTE_IDS.leftType
      ? PANTS_KNEE_PATCH_ATTRIBUTE_IDS.leftModel
      : undefined;
  const modelAttribute = session.attributes.find(
    (attribute) => attribute.id === modelAttributeId,
  );
  const selectedModelIds = modelAttribute
    ? selectedValueIds[String(modelAttribute.id)] ?? []
    : [];

  return modelAttribute?.values
    .find((value) => selectedModelIds.includes(value.id))
    ?.sourceValueId;
}

function isKneePatchTypeAttribute(attributeId: number) {
  return (
    attributeId === PANTS_KNEE_PATCH_ATTRIBUTE_IDS.rightType ||
    attributeId === PANTS_KNEE_PATCH_ATTRIBUTE_IDS.leftType
  );
}

/** Removes a knee-pocket finish that does not belong to its selected model. */
export function sanitizePantsKneePatchTypeSelections(
  session: ConfiguratorSession,
  selectedValueIds: Record<string, number[]>,
) {
  const nextSelectedValueIds = cloneSelectedValueIds(selectedValueIds);

  for (const typeAttributeId of [
    PANTS_KNEE_PATCH_ATTRIBUTE_IDS.rightType,
    PANTS_KNEE_PATCH_ATTRIBUTE_IDS.leftType,
  ]) {
    const typeAttribute = session.attributes.find(
      (attribute) => attribute.id === typeAttributeId,
    );
    const model = getPantsKneePatchModelBySourceValueId(
      getKneePatchModelForTypeAttribute(session, typeAttributeId, nextSelectedValueIds),
    );

    if (!typeAttribute || !model) {
      continue;
    }

    const key = String(typeAttribute.id);
    nextSelectedValueIds[key] = (nextSelectedValueIds[key] ?? []).filter((valueId) => {
      const type = getPantsKneePatchTypeBySourceValueId(
        typeAttribute.values.find((value) => value.id === valueId)?.sourceValueId,
      );
      return isPantsKneePatchTypeAllowedForModel(model, type);
    });
  }

  return nextSelectedValueIds;
}

/**
 * Odoo puede entregar atributos simples sin valor cuando la línea todavía no
 * ha materializado una variante. Los valores auxiliares pueden recibir una
 * opción compatible, pero colores, tallas, modelos y medidas pendientes
 * deben seguir pendientes hasta que el asesor los seleccione.
 */
export function applyFirstOptionDefaults(
  session: ConfiguratorSession,
  selectedValueIds: Record<string, number[]>,
) {
  const nextSelectedValueIds = cloneSelectedValueIds(selectedValueIds);

  for (const attribute of session.attributes) {
    const key = String(attribute.id);

    if (attribute.selectionMode === "multiple") {
      continue;
    }

    const selectedValueIds = nextSelectedValueIds[key] ?? [];
    if (isBootTypeAttribute(attribute.id, attribute.name)) {
      const defaultId = getDefaultBootTypeValueId(attribute.values, selectedValueIds, nextSelectedValueIds, session.exclusions);
      if (defaultId !== undefined) nextSelectedValueIds[key] = [defaultId];
      continue;
    }
    const selectedValues = attribute.values.filter((value) =>
      selectedValueIds.includes(value.id),
    );
    const hasOnlyPlaceholderSelection =
      selectedValues.length > 0 &&
      selectedValues.every((value) => isPlaceholderOption(attribute, value.name));
    if (
      selectedValueIds.length > 0 &&
      !hasOnlyPlaceholderSelection
    ) {
      continue;
    }

    if (requiresAdvisorSelection(attribute)) {
      if (isLowerPocketModelAttribute(attribute)) {
        const placeholder = attribute.values.find((value) => isUnselectedOption(value.name));
        if (placeholder) nextSelectedValueIds[key] = [placeholder.id];
      }
      continue;
    }

    const selected = selectedSet(nextSelectedValueIds);
    const meaningfulValues = attribute.values.filter(
      (value) => !isPlaceholderOption(attribute, value.name),
    );
    // "Sin selección" es el placeholder inicial de este campo. "Ninguno",
    // en cambio, es una elección explícita y válida: se conserva cuando el
    // usuario la elige manualmente, aunque el valor inicial sea Sin selección.
    const candidateValues = isLowerPocketModelAttribute(attribute)
      ? [
          ...attribute.values.filter((value) => isUnselectedOption(value.name)),
          ...meaningfulValues.filter((value) => !isUnselectedOption(value.name)),
        ]
      : meaningfulValues.length > 0
      ? meaningfulValues
      : attribute.values;
    const trimColorCandidateValues = candidateValues;

    const kneePatchModel = getPantsKneePatchModelBySourceValueId(
      getKneePatchModelForTypeAttribute(session, attribute.id, nextSelectedValueIds),
    );
    const compatibleCandidateValues = kneePatchModel
      ? trimColorCandidateValues.filter((value) =>
          isPantsKneePatchTypeAllowedForModel(
            kneePatchModel,
            getPantsKneePatchTypeBySourceValueId(value.sourceValueId),
          ),
        )
      : trimColorCandidateValues;
    const kneeDefaultCandidateValues = isKneePatchTypeAttribute(attribute.id)
      ? [
          ...compatibleCandidateValues.filter(
            (value) =>
              getPantsKneePatchTypeBySourceValueId(value.sourceValueId) ===
              "plain",
          ),
          ...compatibleCandidateValues.filter(
            (value) =>
              getPantsKneePatchTypeBySourceValueId(value.sourceValueId) !==
              "plain",
          ),
        ]
      : compatibleCandidateValues;
    const defaultCandidateValues = kneeDefaultCandidateValues;
    const selectedWithoutPlaceholders = new Set(
      Array.from(selected).filter(
        (valueId) => !selectedValueIds.includes(valueId),
      ),
    );
    const firstCompatibleOption = defaultCandidateValues.find(
      (value) =>
        !conflictsWithCurrentSelection(
          value.id,
          selectedWithoutPlaceholders,
          session.exclusions,
        ),
    );

    if (firstCompatibleOption) {
      nextSelectedValueIds[key] = [firstCompatibleOption.id];
    }
  }

  return nextSelectedValueIds;
}

export function sanitizeSelectedValueIdsForExclusions(
  session: ConfiguratorSession,
  selectedValueIds: Record<string, number[]>,
  preferredValueId?: number,
) {
  const nextSelectedValueIds = cloneSelectedValueIds(selectedValueIds);
  const valueAttributeMap = buildValueAttributeMap(session);

  // A neck may replace incompatible sizes/details, but never the user's gender.
  // UI disables such necks; keep the same priority for stale/programmatic input.
  if (preferredValueId !== undefined && session.attributes.some((attribute) =>
    isNeckModelAttribute(attribute.id, attribute.name) && attribute.values.some((value) => value.id === preferredValueId))) {
    const genderIds = new Set(session.attributes
      .filter((attribute) => attribute.id === CONFIGURATOR_ATTRIBUTE_IDS.gender || normalizeText(attribute.name) === "genero")
      .flatMap((attribute) => nextSelectedValueIds[String(attribute.id)] ?? []));
    if (session.exclusions.some((rule) =>
      (rule.sourceValueId === preferredValueId && genderIds.has(rule.excludedValueId)) ||
      (rule.excludedValueId === preferredValueId && genderIds.has(rule.sourceValueId)))) {
      removeSelectedValue(nextSelectedValueIds, preferredValueId, valueAttributeMap);
      preferredValueId = undefined;
    }
  }

  if (preferredValueId !== undefined) {
    const selected = selectedSet(nextSelectedValueIds);

    for (const rule of session.exclusions) {
      if (
        rule.excludedValueId === preferredValueId &&
        selected.has(rule.sourceValueId) &&
        rule.sourceValueId !== preferredValueId
      ) {
        removeSelectedValue(
          nextSelectedValueIds,
          rule.sourceValueId,
          valueAttributeMap,
        );
      }
    }
  }

  let changed = true;
  while (changed) {
    changed = false;
    const selected = selectedSet(nextSelectedValueIds);

    for (const rule of session.exclusions) {
      if (
        selected.has(rule.sourceValueId) &&
        selected.has(rule.excludedValueId) &&
        rule.excludedValueId !== preferredValueId
      ) {
        removeSelectedValue(
          nextSelectedValueIds,
          rule.excludedValueId,
          valueAttributeMap,
        );
        changed = true;
      }
    }
  }

  return nextSelectedValueIds;
}
