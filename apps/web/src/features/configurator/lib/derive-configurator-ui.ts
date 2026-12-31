import { jacketForTemplate } from "../../preview/models";
import { buildLogoMarker, logosByPlacement, type LogoMarker } from "@repo/shared/logo-preview";
import type { ConfiguratorSession } from "@repo/shared/schemas/configurator";
import type { VisualPlacement } from "@repo/shared/schemas/visual-catalog";
import {
  getPantsKneePatchModelBySourceValueId,
  getPantsKneePatchTypeBySourceValueId,
  getPantsKneeTrimSectionBySourceValueId,
  isPantsKneePatchTypeAllowedForModel,
  PANTS_KNEE_PATCH_ATTRIBUTE_IDS,
  type PantsKneePatchModel,
  type PantsKneePatchType,
} from "@repo/shared/pants-knee-patch-rules";
import {
  CONFIGURATOR_ATTRIBUTE_IDS,
  CONFIGURATOR_VALUE_IDS,
  getTrimSectionKeyBySourceValueId,
  hasSourceValueId,
  isPendingNeckModel,
} from "@repo/shared/configurator-id-rules";
import {
  getMenBlouseNeckAssetPath,
  matchesVisualAssetAttributeId,
} from "@repo/shared/visual-assets";
import { materializeSelectedVisualDefinitions } from "@repo/shared/visual-catalog-runtime";
import {
  resolveSleeveProfileId,
  type SleeveProfileId,
} from "@repo/shared/sleeve-profiles";
import {
  getLowerPocketAuxiliaryAddon,
  getLowerPocketLayout,
  getLowerPocketTypeAttribute,
  type LowerPocketAuxiliaryAddonKind,
  type LowerPocketAuxiliaryAddonSide,
  type LowerPocketLayout,
} from "@repo/shared/lower-pocket-rules";
import {
  getDefaultChestPocketImageSource,
  getDefaultImageSource,
  getBootImageSourceForValue,
  getGarmentDetailImageSourceForValue,
  getImageSourceForValue,
  getProductAssetCatalog,
  getWaistbandImageSourceForValue,
} from "./asset-catalog";

export type UiOption = {
  id: number;
  sourceValueId?: number | undefined;
  name: string;
  colorHex?: string | undefined;
  imageSrc?: string | undefined;
  allowsCustomValue?: boolean | undefined;
};

export type UiAttributeGroup = {
  attributeId: number;
  label: string;
  category?: string | undefined;
  helpText?: string | undefined;
  controlType: "color" | "image" | "chips";
  selectionMode: "single" | "multiple";
  options: UiOption[];
};

export type PreviewScene = {
  jacket?: ReturnType<typeof jacketForTemplate>;
  productName: string;
  baseColorHex: string;
  uniformParts?: {
    blouse: PreviewScene;
    pants: PreviewScene;
  };
  garmentImageSrc?: string | undefined;
  /**
   * Identidad del SVG base cuando el laboratorio lo materializa como data URI.
   * Conserva el archivo para los anclajes geométricos sin reemplazar el arte
   * dinámico que se dibuja en pantalla.
   */
  sleeveAnchorSrc?: string | undefined;
  /** Perfil estable de mangas, independiente del SVG dinámico del editor. */
  sleeveProfileId?: SleeveProfileId | undefined;
  sleeveCalibration?: VisualPlacement["sleeveCalibration"] | undefined;
  sleeveTabCalibration?: VisualPlacement["sleeveTabCalibration"] | undefined;
  suppressGarmentBaseOutline?: boolean | undefined;
  garmentDetailImageSrc?: string | undefined;
  garmentDetailImageSrcs?: string[] | undefined;
  bootImageSrc?: string | undefined;
  waistbandImageSrc?: string | undefined;
  pantsSidePocketType?: "doubleZipper" | "asorsalud" | undefined;
  pantsKneePatchRightModel?: PantsKneePatchModel | undefined;
  pantsKneePatchRightType?: PantsKneePatchType | undefined;
  pantsKneePatchLeftModel?: PantsKneePatchModel | undefined;
  pantsKneePatchLeftType?: PantsKneePatchType | undefined;
  neckImageSrc?: string | undefined;
  /** Compatibilidad temporal para SVG históricos que no tienen arte Hombre completo. */
  useMaleBlouseSilhouette?: boolean | undefined;
  /** Base femenina estable con detalle de cuello dinámico recortado. */
  useStableFemaleBlouseSilhouette?: boolean | undefined;
  /** Ancla vivos a la tinta de una silueta completa materializada por el editor. */
  alignDynamicSleeveTrims?: boolean | undefined;
  /**
   * El SVG del catálogo ya dibuja el cuello. El canvas no debe superponerle
   * los overlays históricos asociados al nombre del archivo.
   */
  hasDynamicNeckVisual?: boolean | undefined;
  lowerPocketImageSrc?: string | undefined;
  lowerPocketLayout: LowerPocketLayout;
  lowerPocketAuxiliaryAddonKind?: LowerPocketAuxiliaryAddonKind | undefined;
  lowerPocketAuxiliaryAddonSide?: LowerPocketAuxiliaryAddonSide | undefined;
  auxiliaryPocketImageSrc?: string | undefined;
  chestPocketType?: string | undefined;
  chestPocketImageSrc?: string | undefined;
  logoMarker?: LogoMarker | undefined;
  trimSections: Array<{
    valueId: number;
    sourceValueId?: number | undefined;
    role?:
      | "backNeck"
      | "upperNeck"
      | "lowerNeck"
      | "chestPocket"
      | "lowerPockets"
      | "auxiliaryPocket"
      | "none";
    key: string;
    label: string;
    colorHex: string;
  }>;
};

export type ConfiguratorUiModel = {
  groups: UiAttributeGroup[];
  summary: Array<{ label: string; value: string }>;
  previewScene: PreviewScene;
  logoSelection?: {
    attributeId: number;
    valueIds: number[];
    label: string;
    placements: Array<{ valueId: number; label: string }>;
  } | undefined;
};

function normalize(value: string) {
  return value
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .trim()
    .toLowerCase();
}

export const UNIFORME_PRODUCT_TEMPLATE_ID = 7;

function isUniformeSession(session: ConfiguratorSession) {
  return (
    session.productTemplateId === UNIFORME_PRODUCT_TEMPLATE_ID ||
    normalize(session.graphicManifestKey) === "uniforme"
  );
}

function getUniformAttributeCategory(attributeName: string) {
  const normalized = normalize(attributeName);

  if (
    normalized === "material" ||
    normalized === "color" ||
    normalized === "genero" ||
    normalized.includes("observaciones") ||
    normalized.includes("logo")
  ) {
    return "Base";
  }

  if (
    normalized.includes("pantalon") ||
    normalized.includes("bota") ||
    normalized.includes("cinturilla") ||
    normalized.includes("pretina") ||
    normalized.includes("rodilla") ||
    normalized.includes("trasero") ||
    normalized.includes("forrado") ||
    normalized.includes("forro")
  ) {
    return "Pantalon";
  }

  if (normalized.includes("seccion de vivo") || normalized.includes("vivo")) {
    return "Vivos";
  }

  return "Blusa";
}

function getPartColorHex(
  session: ConfiguratorSession,
  selectedValueIds: Record<string, number[]>,
  part: "blouse" | "pants",
) {
  const partColorAttribute = findAttributeByName(session, (name) =>
    part === "blouse"
      ? name.includes("color blusa") || name.includes("color de blusa")
      : name.includes("color pantalon") || name.includes("color de pantalon"),
  );
  const selectedPartColor = findSelectedValue(partColorAttribute, selectedValueIds);

  if (selectedPartColor?.colorHex) return selectedPartColor.colorHex;
  // Merlot de la ficha 1363 cuando el conjunto solo trae blanco.
  if (part === "pants" && session.productTemplateId === 1352) return "#6B2636";
  return undefined;
}

type PreviewTrimSection = PreviewScene["trimSections"][number];

export function institutionalTrimAllowed(id: number, neck: string | undefined, label: string) {
  const name = normalize(label);
  if ((id === 1356 || id === 1370) && name.includes("bolsillo") && name.includes("pespunte")) return false;
  if (id !== 1352 && id !== 1362) return true;
  const model = normalize(neck ?? "");
  if (model === "jdc" && name.includes("cuello")) return name.includes("lineal");
  if (model === "presillas" && name.includes("cuello")) return !name.includes("lineal");
  return true;
}

function getUniformTrimSectionText(section: PreviewTrimSection) {
  return normalize(`${section.key} ${section.label}`);
}

function isPantsUniformTrimSection(section: PreviewTrimSection) {
  if (getPantsKneeTrimSectionBySourceValueId(section.sourceValueId)) {
    return true;
  }

  const normalized = getUniformTrimSectionText(section);

  return (
    normalized.includes("pantalon") ||
    normalized.includes("bota") ||
    normalized.includes("pretina") ||
    normalized.includes("cinturilla") ||
    normalized.includes("rodilla") ||
    normalized.includes("trasero") ||
    normalized.includes("forrado") ||
    normalized.includes("forro") ||
    normalized.includes("bolsillo lateral")
  );
}

function isBlouseUniformTrimSection(section: PreviewTrimSection) {
  const normalized = getUniformTrimSectionText(section);

  return (
    section.role === "backNeck" ||
    section.role === "upperNeck" ||
    section.role === "lowerNeck" ||
    section.role === "chestPocket" ||
    section.role === "lowerPockets" ||
    section.role === "auxiliaryPocket" ||
    normalized.includes("cogotera") ||
    normalized.includes("cuello") ||
    normalized.includes("manga") ||
    normalized.includes("presilla") ||
    normalized.includes("pespunte") ||
    normalized.includes("bolsillo pecho") ||
    normalized.includes("bolsillo de pecho") ||
    normalized.includes("bolsillos inferiores") ||
    normalized.includes("bolsillo inferior") ||
    normalized.includes("bolsillo auxiliar") ||
    normalized.includes("cremallera") ||
    normalized.includes("aletas")
  );
}

function isSharedUniformTrimSection(section: PreviewTrimSection) {
  return getUniformTrimSectionText(section).includes("pespunte");
}

function getUniformBlouseTrimSections(sections: PreviewTrimSection[]) {
  return sections.filter(
    (section) =>
      isBlouseUniformTrimSection(section) &&
      (!isPantsUniformTrimSection(section) || isSharedUniformTrimSection(section)),
  );
}

function getUniformPantsTrimSections(sections: PreviewTrimSection[]) {
  return sections.filter(
    (section) =>
      isPantsUniformTrimSection(section) || isSharedUniformTrimSection(section),
  );
}

function removePantsKneePatchFromUniformBlouseScene(scene: PreviewScene) {
  const blouseScene: PreviewScene = {
    ...scene,
  };

  delete blouseScene.pantsKneePatchRightModel;
  delete blouseScene.pantsKneePatchRightType;
  delete blouseScene.pantsKneePatchLeftModel;
  delete blouseScene.pantsKneePatchLeftType;

  return blouseScene;
}

function isPantsSidePocketUniformTrimSection(section: PreviewTrimSection) {
  const normalized = getUniformTrimSectionText(section);

  return (
    normalized.includes("bolsillo lateral de pantalon") ||
    (normalized.includes("bolsillo lateral") && normalized.includes("pantalon"))
  );
}

function ensureUniformPantsSidePocketForTrim(scene: PreviewScene): PreviewScene {
  if (
    scene.pantsSidePocketType ||
    !scene.trimSections.some(isPantsSidePocketUniformTrimSection)
  ) {
    return scene;
  }

  return {
    ...scene,
    pantsSidePocketType: "doubleZipper",
  };
}

function getSelectedOptions(
  attribute: ConfiguratorSession["attributes"][number] | undefined,
  selectedValueIds: Record<string, number[]>,
) {
  if (!attribute) {
    return [];
  }

  const ids = new Set(selectedValueIds[String(attribute.id)] ?? []);
  return attribute.values.filter((value) => ids.has(value.id));
}

function getHelpText(attributeName: string) {
  const normalized = normalize(attributeName);

  if (normalized.includes("cuello")) {
    return "Selecciona el cuello que mejor representa la prenda.";
  }
  if (normalized.includes("bolsillo")) {
    return "Ajusta la configuracion visual segun la necesidad del cliente.";
  }
  if (normalized.includes("color")) {
    return "Usa los colores exactos configurados en Odoo para el prototipo.";
  }
  if (normalized.includes("vivo")) {
    return "Estas selecciones controlan bordes y vivos visibles en la ilustracion.";
  }
  return undefined;
}

function getImageSource(
  graphicManifestKey: string,
  attribute: ConfiguratorSession["attributes"][number],
  value: ConfiguratorSession["attributes"][number]["values"][number],
) {
  return getImageSourceForValue(
    graphicManifestKey,
    attribute.id,
    value.id,
    attribute.name,
    value.name,
    value.sourceValueId,
  );
}

function getOptionImageSource(
  graphicManifestKey: string,
  attribute: ConfiguratorSession["attributes"][number],
  value: ConfiguratorSession["attributes"][number]["values"][number],
) {
  return (
    value.optionImageSrc ??
    getImageSource(graphicManifestKey, attribute, value) ??
    getGarmentDetailImageSourceForValue(
      graphicManifestKey,
      attribute.id,
      value.id,
      attribute.name,
      value.name,
      value.sourceValueId,
    )
  );
}

function getControlType(
  attribute: ConfiguratorSession["attributes"][number],
): UiAttributeGroup["controlType"] {
  if (attribute.displayType === "color") {
    return "color";
  }

  if (attribute.displayType === "image") {
    return "image";
  }

  return "chips";
}

function findAttributeByName(
  session: ConfiguratorSession,
  matcher: (normalizedName: string) => boolean,
) {
  return session.attributes.find((attribute) => matcher(normalize(attribute.name)));
}

function findSelectedValue(
  attribute: ConfiguratorSession["attributes"][number] | undefined,
  selectedValueIds: Record<string, number[]>,
) {
  if (!attribute) {
    return undefined;
  }

  const selectedIds = new Set(selectedValueIds[String(attribute.id)] ?? []);
  return attribute.values.find((value) => selectedIds.has(value.id));
}

function findAttributeByIdOrName(
  session: ConfiguratorSession,
  attributeId: number,
  matcher: (normalizedName: string) => boolean,
) {
  return (
    session.attributes.find((attribute) => attribute.id === attributeId) ??
    findAttributeByName(session, matcher)
  );
}

function isSleeveModelAttributeName(normalizedName: string) {
  return (
    normalizedName.includes("modelo de mangas") ||
    normalizedName.includes("modelo mangas") ||
    normalizedName.includes("modelo de manga") ||
    normalizedName.includes("modelo manga")
  );
}

function isAuxiliaryPocketTypeAttributeName(normalizedName: string) {
  return (
    normalizedName.includes("tipo") &&
    normalizedName.includes("bolsillo") &&
    normalizedName.includes("auxiliar")
  );
}

const LOWER_POCKET_AUXILIARY_ADDON_FILE_NAMES = [
  "blouse-model-14.svg",
  "blouse-model-15.svg",
  "blouse-model-19-ribete-lower-pocket.svg",
] as const;

function supportsLowerPocketAuxiliaryAddon(src: string | undefined) {
  return (
    src !== undefined &&
    LOWER_POCKET_AUXILIARY_ADDON_FILE_NAMES.some((fileName) =>
      src.endsWith(fileName),
    )
  );
}

function compactUnique(values: Array<string | undefined>) {
  return Array.from(
    new Set(values.filter((value): value is string => Boolean(value))),
  );
}

function matchesCatalogAttribute(
  catalog: ReturnType<typeof getProductAssetCatalog>,
  key: Parameters<typeof matchesVisualAssetAttributeId>[1],
  attribute: ConfiguratorSession["attributes"][number],
) {
  return catalog
    ? matchesVisualAssetAttributeId(catalog, key, attribute.id)
    : false;
}

function getSelectedTrimSections(
  session: ConfiguratorSession,
  selectedValueIds: Record<string, number[]>,
) {
  const catalog = getProductAssetCatalog(session.graphicManifestKey);
  const sectionAttribute =
    session.attributes.find(
      (attribute) =>
        matchesCatalogAttribute(catalog, "trimSections", attribute),
    ) ??
    findAttributeByName(session, (name) => name.includes("seccion de vivo"));

  const colorAttributes = session.attributes.filter(
    (attribute) =>
      matchesCatalogAttribute(catalog, "trimColor", attribute) ||
      normalize(attribute.name).includes("color de vivo"),
  );
  const globalColor = findSelectedValue(colorAttributes[0], selectedValueIds);

  const enabledSections = sectionAttribute
    ? getSelectedOptions(sectionAttribute, selectedValueIds)
    : [];
  const roleEntries = Object.entries(catalog?.trimSectionValueIds ?? {});

  function resolveTrimRole(section: ConfiguratorSession["attributes"][number]["values"][number]) {
    const configuredRole = roleEntries.find(([, valueIds]) =>
      valueIds.includes(section.sourceValueId ?? section.id),
    )?.[0] as
      | PreviewScene["trimSections"][number]["role"]
      | undefined;

    if (configuredRole) {
      return configuredRole;
    }

    const normalizedSection = normalize(section.name);

    if (normalizedSection === "cogotera") {
      return "backNeck";
    }

    if (
      normalizedSection === "cuello" ||
      normalizedSection.includes("cuello alto") ||
      normalizedSection.includes("cuello completo") ||
      normalizedSection.includes("cuello borde dividido superior")
    ) {
      return "upperNeck";
    }

    if (
      normalizedSection.includes("cuello bajo") ||
      normalizedSection.includes("cuello inferior") ||
      normalizedSection.includes("cuello borde dividido inferior")
    ) {
      return "lowerNeck";
    }

    if (
      normalizedSection.includes("bolsillo pecho") ||
      normalizedSection.includes("bolsillo de pecho")
    ) {
      return "chestPocket";
    }

    if (normalizedSection.includes("bolsillos inferiores parte superior")) {
      return "lowerPockets";
    }

    if (normalizedSection.includes("bolsillo auxiliar")) {
      return "auxiliaryPocket";
    }

    if (normalizedSection.includes("sin vivos")) {
      return "none";
    }

    return undefined;
  }

  const hasNoTrimSelection = enabledSections.some((section) => {
    const role = resolveTrimRole(section);
    const normalizedSection = normalize(section.name);

    return (
      role === "none" ||
      normalizedSection === "sin vivos" ||
      normalizedSection === "sin cuello" ||
      normalizedSection === "sin cuellos"
    );
  });

  if (hasNoTrimSelection) {
    return [];
  }

  const selectedSections =
    !sectionAttribute || enabledSections.length === 0
      ? []
      : enabledSections.flatMap((section) => {
          const matchingColorAttribute = colorAttributes.find((attribute) =>
            normalize(attribute.name).includes(normalize(section.name)),
          );
          const sectionColor =
            findSelectedValue(matchingColorAttribute, selectedValueIds) ??
            globalColor;

          if (!sectionColor?.colorHex) {
            return [];
          }

          const role = resolveTrimRole(section);

          return [
            {
              valueId: section.id,
              ...(section.sourceValueId !== undefined
                ? { sourceValueId: section.sourceValueId }
                : {}),
              ...(role ? { role } : {}),
              key:
                getTrimSectionKeyBySourceValueId(section.sourceValueId) ??
                normalize(section.name).replace(/[^a-z0-9]+/g, "-"),
              label: section.name,
              colorHex: sectionColor.colorHex,
            },
          ];
        });

  return selectedSections;
}

function hasActiveNeckModel(value: KneePatchOption | undefined) {
  return value !== undefined && !isPendingNeckModel(value);
}

function isNeckDependentTrimSection(section: PreviewTrimSection) {
  const name = normalize(`${section.key} ${section.label}`);
  return section.role === "backNeck" ||
    section.role === "upperNeck" ||
    section.role === "lowerNeck" ||
    name.includes("cuello") ||
    name.includes("cogotera");
}

function isVisibleChestPocketModel(valueName: string | undefined) {
  if (!valueName) {
    return false;
  }

  const normalized = normalize(valueName);

  return !isNoChestPocket(normalized);
}

function getOptionName(
  value: Pick<KneePatchOption, "name"> | string | undefined,
) {
  return typeof value === "string" ? value : value?.name;
}

function isNoChestPocket(value: KneePatchOption | string | undefined) {
  if (hasSourceValueId(typeof value === "string" ? undefined : value, CONFIGURATOR_VALUE_IDS.noChestPocket)) {
    return true;
  }

  const valueName = getOptionName(value);
  if (!valueName) {
    return false;
  }

  const normalized = normalize(valueName);

  return (
    normalized.includes("ninguno") ||
    normalized.includes("sin bolsillo") ||
    normalized === "no"
  );
}

function isNoLogo(value: KneePatchOption | string | undefined) {
  const valueName = getOptionName(value);
  if (!valueName) {
    return false;
  }

  const normalized = normalize(valueName);

  return (
    normalized.includes("sin logo") ||
    normalized.includes("sin seleccion") ||
    normalized === "no"
  );
}

function isPantsSidePocketAttributeName(normalizedName: string) {
  return (
    normalizedName === "lateral" ||
    normalizedName === "internos" ||
    (normalizedName.includes("bolsillo") &&
      (normalizedName.includes("lateral") || normalizedName.includes("pretina")))
  );
}

function isDoubleZipperSidePocket(value: KneePatchOption | string | undefined) {
  if (hasSourceValueId(typeof value === "string" ? undefined : value, CONFIGURATOR_VALUE_IDS.pantsSidePocket.doubleZipper)) return true;
  const valueName = getOptionName(value);
  if (!valueName) {
    return false;
  }

  const normalized = normalize(valueName);

  return normalized.includes("doble") && normalized.includes("cremallera");
}

function isExternalSidePocket(value: KneePatchOption | string | undefined) {
  if (hasSourceValueId(typeof value === "string" ? undefined : value, CONFIGURATOR_VALUE_IDS.pantsSidePocket.external)) return true;
  const valueName = getOptionName(value);
  return valueName ? normalize(valueName) === "externo" : false;
}

function isOriginalSidePocket(value: KneePatchOption | string | undefined) {
  if (hasSourceValueId(typeof value === "string" ? undefined : value, CONFIGURATOR_VALUE_IDS.pantsSidePocket.original)) return true;
  const valueName = getOptionName(value);
  return valueName ? normalize(valueName) === "original" : false;
}

function isAsorsaludSidePocket(value: KneePatchOption | string | undefined) {
  if (hasSourceValueId(typeof value === "string" ? undefined : value, CONFIGURATOR_VALUE_IDS.pantsSidePocket.asorsalud)) return true;
  const valueName = getOptionName(value);
  return valueName ? normalize(valueName) === "asorsalud" : false;
}

function isKneePatchModelAttributeName(
  normalizedName: string,
  side: "derecha" | "izquierda",
) {
  return (
    normalizedName.includes("modelo") &&
    normalizedName.includes("bolsillo") &&
    normalizedName.includes("parche") &&
    normalizedName.includes("rodilla") &&
    normalizedName.includes(side)
  );
}

function isKneePatchTypeAttributeName(
  normalizedName: string,
  side: "derecha" | "izquierda",
) {
  return (
    normalizedName.includes("tipo") &&
    normalizedName.includes("bolsillo") &&
    normalizedName.includes("parche") &&
    normalizedName.includes("rodilla") &&
    normalizedName.includes(side)
  );
}

function isSquareKneePatch(valueName: string | undefined) {
  if (!valueName) {
    return false;
  }

  const value = normalize(valueName);
  return value.includes("cuadrado") || value.includes("rectangular");
}

function isCamouflageKneePatch(valueName: string | undefined) {
  return valueName ? normalize(valueName).includes("camuflado") : false;
}

function isPointKneePatch(valueName: string | undefined) {
  return valueName ? normalize(valueName).includes("punta") : false;
}

function isInternalKneePatch(valueName: string | undefined) {
  return valueName ? normalize(valueName).includes("interno") : false;
}

function isTriangularFlapKneePatch(valueName: string | undefined) {
  if (!valueName) {
    return false;
  }

  const normalized = normalize(valueName);

  return normalized.includes("pestana") && normalized.includes("triangular");
}

function isRibeteKneePatch(valueName: string | undefined) {
  return valueName ? normalize(valueName).includes("ribete") : false;
}

function isHorizontalZipperKneePatch(valueName: string | undefined) {
  if (!valueName) {
    return false;
  }

  const normalized = normalize(valueName);

  return normalized.includes("cremallera") && normalized.includes("horizontal");
}

function isVerticalZipperKneePatch(valueName: string | undefined) {
  if (!valueName) {
    return false;
  }

  const normalized = normalize(valueName);

  return normalized.includes("cremallera") && normalized.includes("vertical");
}

function isGenericZipperKneePatch(valueName: string | undefined) {
  if (!valueName) {
    return false;
  }

  const normalized = normalize(valueName);

  return (
    normalized.includes("cremallera") &&
    !normalized.includes("horizontal") &&
    !normalized.includes("vertical")
  );
}

function isButtonKneePatch(valueName: string | undefined) {
  if (!valueName) {
    return false;
  }

  const normalized = normalize(valueName);

  return normalized.includes("boton");
}

function isDoubleButtonKneePatch(valueName: string | undefined) {
  if (!valueName) {
    return false;
  }

  const normalized = normalize(valueName);

  return normalized.includes("doble") && normalized.includes("boton");
}

function isVelcroKneePatch(valueName: string | undefined) {
  return valueName ? normalize(valueName).includes("velcro") : false;
}

function isSnapKneePatch(valueName: string | undefined) {
  return valueName ? normalize(valueName).includes("broche") : false;
}

function isOverlaidKneePatch(valueName: string | undefined) {
  return valueName ? normalize(valueName).includes("sobrepuesto") : false;
}

function isBuckleKneePatch(valueName: string | undefined) {
  return valueName ? normalize(valueName).includes("hebilla") : false;
}

function isPenSeamKneePatch(valueName: string | undefined) {
  if (!valueName) {
    return false;
  }

  const normalized = normalize(valueName);

  return normalized.includes("costura") && normalized.includes("esfero");
}

function isPlainKneePatch(valueName: string | undefined) {
  if (!valueName) {
    return false;
  }

  const normalized = normalize(valueName);

  return normalized.includes("lizo") || normalized.includes("liso");
}

type KneePatchOption = ConfiguratorSession["attributes"][number]["values"][number];

function resolveKneePatchModel(option: KneePatchOption): PantsKneePatchModel | undefined {
  const model = getPantsKneePatchModelBySourceValueId(option.sourceValueId);

  if (model) {
    return model;
  }

  if (isCamouflageKneePatch(option.name)) {
    return "camouflage";
  }
  if (isPointKneePatch(option.name)) {
    return "point";
  }
  if (isInternalKneePatch(option.name)) {
    return "internal";
  }
  if (isRibeteKneePatch(option.name)) {
    return "ribete";
  }
  if (isTriangularFlapKneePatch(option.name)) {
    return "triangularFlap";
  }

  return isSquareKneePatch(option.name) ? "square" : undefined;
}

function resolveKneePatchType(option: KneePatchOption): PantsKneePatchType | undefined {
  const type = getPantsKneePatchTypeBySourceValueId(option.sourceValueId);

  if (type) {
    return type;
  }

  if (isSnapKneePatch(option.name)) return "snap";
  if (isOverlaidKneePatch(option.name)) return "overlaid";
  if (isDoubleButtonKneePatch(option.name)) return "doubleButton";
  if (isButtonKneePatch(option.name)) return "button";
  if (isVelcroKneePatch(option.name)) return "velcro";
  if (isBuckleKneePatch(option.name)) return "buckle";
  if (isPenSeamKneePatch(option.name)) return "penSeam";
  if (isGenericZipperKneePatch(option.name)) return "zipper";
  if (isHorizontalZipperKneePatch(option.name)) return "horizontalZipper";
  if (isVerticalZipperKneePatch(option.name)) return "verticalZipper";

  return isPlainKneePatch(option.name) ? "plain" : undefined;
}

function isPespunteGarment(value: KneePatchOption | string | undefined) {
  if (hasSourceValueId(typeof value === "string" ? undefined : value, CONFIGURATOR_VALUE_IDS.pespunte)) return true;
  const valueName = getOptionName(value);
  return valueName ? normalize(valueName).includes("pespunte") : false;
}

const BLUSA_PESPUNTE_STITCHING_DETAIL_IMAGE_SRC =
  "/assets/catalog/blusa-antifluido-t180/detail-overlays/blouse-model-45-pespunte-stitching.svg";
const BLUSA_PESPUNTE_MODEL_IMAGE_SRC =
  "/assets/catalog/blusa-antifluido-t180/svg-clean/blouse-model-45-pespunte.svg";
const BLUSA_CLOSED_NO_COLLAR_IMAGE_SRC =
  "/assets/catalog/blusa-antifluido-t180/svg-clean/blouse-base-closed-no-collar.svg";
const BLUSA_MEN_CLOSED_NO_COLLAR_IMAGE_SRC =
  "/assets/catalog/blusa-antifluido-t180/svg-clean/blouse-base-closed-no-collar-men.svg";
const PANTALON_PESPUNTE_STITCHING_DETAIL_IMAGE_SRC =
  "/assets/catalog/pantalon/detail-overlays/pants-pespunte-stitching.svg";

function isYesOption(value: KneePatchOption | string | undefined) {
  if (hasSourceValueId(typeof value === "string" ? undefined : value, CONFIGURATOR_VALUE_IDS.yes)) return true;
  const valueName = getOptionName(value);
  return valueName ? normalize(valueName) === "si" : false;
}

function hasUniformPespunteSelection(
  session: ConfiguratorSession,
  selectedValueIds: Record<string, number[]>,
) {
  const pespunteAttributes = session.attributes.filter(
    (attribute) =>
      attribute.id === CONFIGURATOR_ATTRIBUTE_IDS.blousePespunte ||
      (normalize(attribute.name).includes("lleva") &&
        normalize(attribute.name).includes("pespunte")),
  );

  return pespunteAttributes.some((attribute) =>
    getSelectedOptions(attribute, selectedValueIds).some(
      (option) => isYesOption(option) || isPespunteGarment(option),
    ),
  );
}

function withGarmentDetailImageSrc(
  scene: PreviewScene,
  detailImageSrc: string,
) {
  const garmentDetailImageSrcs = compactUnique([
    ...(scene.garmentDetailImageSrcs ??
      (scene.garmentDetailImageSrc ? [scene.garmentDetailImageSrc] : [])),
    detailImageSrc,
  ]);
  const garmentDetailImageSrc = garmentDetailImageSrcs[0] ?? detailImageSrc;

  return {
    ...scene,
    garmentDetailImageSrc,
    garmentDetailImageSrcs,
  };
}

function withUniformBlousePespunte(scene: PreviewScene) {
  return withGarmentDetailImageSrc(
    scene,
    BLUSA_PESPUNTE_STITCHING_DETAIL_IMAGE_SRC,
  );
}

function withUniformPantsPespunte(scene: PreviewScene) {
  return withGarmentDetailImageSrc(
    scene,
    PANTALON_PESPUNTE_STITCHING_DETAIL_IMAGE_SRC,
  );
}

type TextStyleAttributeDependency = {
  // Algunos atributos son heredados de Odoo sin un ID estable compartido.
  // En esos casos los resolvemos exclusivamente por su nombre semántico.
  toggleAttributeId?: number;
  styleAttributeId?: number;
  toggleTerms: string[];
  styleTerms: string[];
};

const textStyleAttributeDependencies: TextStyleAttributeDependency[] = [
  {
    // Este par no tiene un ID estable en los catálogos históricos. Debe
    // mantenerse junto a los demás textos opcionales de bordado.
    toggleTerms: ["texto", "pecho", "izquierdo"],
    styleTerms: ["color", "fuente", "texto", "pecho", "izquierdo"],
  },
  {
    toggleAttributeId: CONFIGURATOR_ATTRIBUTE_IDS.textRightChest,
    styleAttributeId: CONFIGURATOR_ATTRIBUTE_IDS.textRightChestStyle,
    toggleTerms: ["texto", "pecho", "derecho"],
    styleTerms: ["color", "fuente", "texto", "pecho", "derecho"],
  },
  {
    toggleAttributeId: CONFIGURATOR_ATTRIBUTE_IDS.textAboveChestPocket,
    styleAttributeId: CONFIGURATOR_ATTRIBUTE_IDS.textAboveChestPocketStyle,
    toggleTerms: ["texto", "pecho", "encima", "bolsillo"],
    styleTerms: ["color", "fuente", "texto", "pecho", "encima", "bolsillo"],
  },
  {
    toggleAttributeId: CONFIGURATOR_ATTRIBUTE_IDS.textUpperChestPocket,
    styleAttributeId: CONFIGURATOR_ATTRIBUTE_IDS.textUpperChestPocketStyle,
    toggleTerms: ["texto", "bolsillo", "superior", "pecho"],
    styleTerms: ["color", "fuente", "texto", "bolsillo", "superior", "pecho"],
  },
  {
    toggleAttributeId: CONFIGURATOR_ATTRIBUTE_IDS.textLowerChestPocket,
    styleAttributeId: CONFIGURATOR_ATTRIBUTE_IDS.textLowerChestPocketStyle,
    toggleTerms: ["texto", "bolsillo", "inferior", "pecho"],
    styleTerms: ["color", "fuente", "texto", "bolsillo", "inferior", "pecho"],
  },
  {
    toggleAttributeId: CONFIGURATOR_ATTRIBUTE_IDS.textRightSleeve,
    styleAttributeId: CONFIGURATOR_ATTRIBUTE_IDS.textRightSleeveStyle,
    toggleTerms: ["texto", "manga", "derecha"],
    styleTerms: ["color", "fuente", "texto", "manga", "derecha"],
  },
  {
    toggleAttributeId: CONFIGURATOR_ATTRIBUTE_IDS.textLeftSleeve,
    styleAttributeId: CONFIGURATOR_ATTRIBUTE_IDS.textLeftSleeveStyle,
    toggleTerms: ["texto", "manga", "izquierda"],
    styleTerms: ["color", "fuente", "texto", "manga", "izquierda"],
  },
  {
    toggleAttributeId: CONFIGURATOR_ATTRIBUTE_IDS.textBack,
    styleAttributeId: CONFIGURATOR_ATTRIBUTE_IDS.textBackStyle,
    toggleTerms: ["texto", "espalda"],
    styleTerms: ["color", "fuente", "texto", "espalda"],
  },
];

function normalizedIncludesAll(normalizedValue: string, terms: string[]) {
  return terms.every((term) => normalizedValue.includes(term));
}

function isYesTextToggleValue(value: KneePatchOption | string) {
  if (hasSourceValueId(typeof value === "string" ? undefined : value, CONFIGURATOR_VALUE_IDS.yes)) {
    return true;
  }

  const valueName = getOptionName(value);
  if (!valueName) {
    return false;
  }

  const normalized = normalize(valueName);

  return normalized === "si" || normalized === "con texto";
}

function findTextToggleAttribute(
  session: ConfiguratorSession,
  dependency: TextStyleAttributeDependency,
) {
  return session.attributes.find(
    (attribute) =>
      (dependency.toggleAttributeId !== undefined &&
        attribute.id === dependency.toggleAttributeId) ||
      (normalizedIncludesAll(
        normalize(attribute.name),
        dependency.toggleTerms,
      ) &&
        !normalize(attribute.name).includes("color") &&
        !normalize(attribute.name).includes("fuente")),
  );
}

function getTextStyleDependencyForAttribute(
  attribute: Pick<ConfiguratorSession["attributes"][number], "id" | "name">,
) {
  const dependencyById = textStyleAttributeDependencies.find(
    (dependency) =>
      dependency.styleAttributeId !== undefined &&
      dependency.styleAttributeId === attribute.id,
  );

  if (dependencyById) {
    return dependencyById;
  }

  const normalizedName = normalize(attribute.name);
  return normalizedName.includes("color") && normalizedName.includes("fuente")
    ? textStyleAttributeDependencies.find((dependency) =>
        normalizedIncludesAll(normalizedName, dependency.styleTerms),
      )
    : undefined;
}

function findTextStyleAttributes(
  session: ConfiguratorSession,
  toggleAttributeId: number,
  dependency: TextStyleAttributeDependency,
) {
  return session.attributes.filter(
    (attribute) =>
      attribute.id !== toggleAttributeId &&
      ((dependency.styleAttributeId !== undefined &&
        attribute.id === dependency.styleAttributeId) ||
        normalizedIncludesAll(normalize(attribute.name), dependency.styleTerms)),
  );
}

function isTextToggleAttributeForAdditionalEmbroidery(
  attribute: Pick<ConfiguratorSession["attributes"][number], "id" | "name">,
) {
  if (
    textStyleAttributeDependencies.some(
      (dependency) =>
        dependency.toggleAttributeId !== undefined &&
        dependency.toggleAttributeId === attribute.id,
    )
  ) {
    return true;
  }

  const normalizedName = normalize(attribute.name);

  if (
    normalizedName.includes("color") ||
    normalizedName.includes("fuente")
  ) {
    return false;
  }

  return textStyleAttributeDependencies.some((dependency) =>
    normalizedIncludesAll(normalizedName, dependency.toggleTerms),
  );
}

function isBootTypeAttributeName(normalizedName: string) {
  return (
    normalizedName === "tipo bota" ||
    normalizedName === "tipo de bota" ||
    normalizedName === "modelo bota" ||
    normalizedName === "modelo de bota"
  );
}

function isBootMeasurementAttributeName(normalizedName: string) {
  return (
    normalizedName.includes("bota") &&
    (normalizedName.includes("largo") || normalizedName.includes("ancho"))
  );
}

function isOriginalBootValue(value: KneePatchOption | string) {
  if (hasSourceValueId(typeof value === "string" ? undefined : value, CONFIGURATOR_VALUE_IDS.originalBoot)) {
    return true;
  }

  const valueName = getOptionName(value);
  if (!valueName) {
    return false;
  }

  return normalize(valueName) === "original";
}

function isBootOpeningWithZipperOption(value: KneePatchOption | string) {
  if (
    typeof value !== "string" &&
    (hasSourceValueId(value, CONFIGURATOR_VALUE_IDS.bootOpening.front) ||
      hasSourceValueId(value, CONFIGURATOR_VALUE_IDS.bootOpening.lateral))
  ) {
    return true;
  }

  const valueName = getOptionName(value);

  if (!valueName) {
    return false;
  }

  const normalizedName = normalize(valueName);

  return (
    normalizedName === "abertura frontal" ||
    normalizedName === "abertura lateral"
  );
}

function getDefaultBootMeasurementValue(
  attribute: ConfiguratorSession["attributes"][number],
) {
  return (
    attribute.values.find((value) => value.allowsCustomValue) ??
    attribute.values[0]
  );
}

export function applyBootMeasurementSelections(
  session: ConfiguratorSession,
  selectedValueIds: Record<string, number[]>,
) {
  const bootTypeAttribute = findAttributeByIdOrName(
    session,
    CONFIGURATOR_ATTRIBUTE_IDS.bootType,
    isBootTypeAttributeName,
  );

  if (!bootTypeAttribute) {
    return selectedValueIds;
  }

  const selectedBootType = findSelectedValue(
    bootTypeAttribute,
    selectedValueIds,
  );

  if (!selectedBootType) {
    return selectedValueIds;
  }

  const measurementAttributes = session.attributes.filter(
    (attribute) =>
      attribute.id !== bootTypeAttribute.id &&
      (attribute.id === CONFIGURATOR_ATTRIBUTE_IDS.bootLength ||
        attribute.id === CONFIGURATOR_ATTRIBUTE_IDS.bootWidth ||
        isBootMeasurementAttributeName(normalize(attribute.name))),
  );

  if (measurementAttributes.length === 0) {
    return selectedValueIds;
  }

  let nextSelectedValueIds = selectedValueIds;
  let hasChanges = false;

  const ensureWritableSelections = () => {
    if (hasChanges) {
      return;
    }

    nextSelectedValueIds = Object.fromEntries(
      Object.entries(selectedValueIds).map(([attributeId, valueIds]) => [
        attributeId,
        [...valueIds],
      ]),
    );
    hasChanges = true;
  };

  if (isOriginalBootValue(selectedBootType)) {
    for (const attribute of measurementAttributes) {
      const key = String(attribute.id);

      if ((nextSelectedValueIds[key] ?? []).length === 0) {
        continue;
      }

      ensureWritableSelections();
      nextSelectedValueIds[key] = [];
    }

    return nextSelectedValueIds;
  }

  for (const attribute of measurementAttributes) {
    const key = String(attribute.id);

    if ((nextSelectedValueIds[key] ?? []).length > 0) {
      continue;
    }

    const defaultValue = getDefaultBootMeasurementValue(attribute);

    if (!defaultValue) {
      continue;
    }

    ensureWritableSelections();
    nextSelectedValueIds[key] = [defaultValue.id];
  }

  return nextSelectedValueIds;
}

export function applyDefaultTextStyleSelections(
  session: ConfiguratorSession,
  selectedValueIds: Record<string, number[]>,
) {
  let nextSelectedValueIds = selectedValueIds;
  let hasChanges = false;

  for (const dependency of textStyleAttributeDependencies) {
    const toggleAttribute = findTextToggleAttribute(session, dependency);

    if (!toggleAttribute) {
      continue;
    }

    const isTextEnabled = getSelectedOptions(
      toggleAttribute,
      selectedValueIds,
    ).some((value) => isYesTextToggleValue(value));

    if (!isTextEnabled) {
      continue;
    }

    for (const styleAttribute of findTextStyleAttributes(
      session,
      toggleAttribute.id,
      dependency,
    )) {
      if (
        (nextSelectedValueIds[String(styleAttribute.id)] ?? []).length > 0
      ) {
        continue;
      }

      const defaultValue =
        styleAttribute.values.find((value) =>
          hasSourceValueId(value, CONFIGURATOR_VALUE_IDS.textStyle),
        ) ??
        styleAttribute.values.find(
          (value) => normalize(value.name) === "color y fuente",
        ) ??
        styleAttribute.values.find((value) =>
          normalizedIncludesAll(normalize(value.name), ["color", "fuente"]),
        );

      if (!defaultValue) {
        continue;
      }

      if (!hasChanges) {
        nextSelectedValueIds = Object.fromEntries(
          Object.entries(selectedValueIds).map(([attributeId, valueIds]) => [
            attributeId,
            [...valueIds],
          ]),
        );
        hasChanges = true;
      }

      nextSelectedValueIds[String(styleAttribute.id)] = [defaultValue.id];
    }
  }

  return nextSelectedValueIds;
}

export function getHiddenTextStyleAttributeIds(
  session: ConfiguratorSession,
  selectedValueIds: Record<string, number[]>,
) {
  const hiddenAttributeIds = new Set<number>();

  for (const attribute of session.attributes) {
    const dependency = getTextStyleDependencyForAttribute(attribute);

    if (!dependency) {
      continue;
    }

    const toggleAttribute = findTextToggleAttribute(session, dependency);
    const isTextEnabled =
      toggleAttribute !== undefined &&
      getSelectedOptions(toggleAttribute, selectedValueIds).some((value) =>
        isYesTextToggleValue(value),
      );

    if (!isTextEnabled) {
      hiddenAttributeIds.add(attribute.id);
    }
  }

  return hiddenAttributeIds;
}

function getHiddenLowerPocketZipperOptionAttributeIds(
  session: ConfiguratorSession,
  selectedValueIds: Record<string, number[]>,
) {
  const hiddenAttributeIds = new Set<number>();
  const toggleAttribute = findAttributeByIdOrName(
    session,
    CONFIGURATOR_ATTRIBUTE_IDS.lowerPocketZipper,
    (name) =>
      normalizedIncludesAll(name, [
        "bolsillos",
        "inferiores",
        "cremallera",
      ]) && !name.includes("opciones"),
  );

  if (!toggleAttribute) {
    return hiddenAttributeIds;
  }

  const isEnabled = getSelectedOptions(
    toggleAttribute,
    selectedValueIds,
  ).some((value) => isYesTextToggleValue(value));

  if (isEnabled) {
    return hiddenAttributeIds;
  }

  for (const attribute of session.attributes) {
    if (
      attribute.id === CONFIGURATOR_ATTRIBUTE_IDS.lowerPocketType ||
      normalize(attribute.name) === "opciones de cremallera"
    ) {
      hiddenAttributeIds.add(attribute.id);
    }
  }

  return hiddenAttributeIds;
}

export function applyLowerPocketZipperDefaultSelection(
  session: ConfiguratorSession,
  selectedValueIds: Record<string, number[]>,
  changedAttributeId: number,
) {
  const toggleAttribute = findAttributeByIdOrName(
    session,
    CONFIGURATOR_ATTRIBUTE_IDS.lowerPocketZipper,
    (name) =>
      normalizedIncludesAll(name, [
        "bolsillos",
        "inferiores",
        "cremallera",
      ]) && !name.includes("opciones"),
  );

  if (toggleAttribute?.id !== changedAttributeId) {
    return selectedValueIds;
  }

  const zipperIsEnabled = getSelectedOptions(
    toggleAttribute,
    selectedValueIds,
  ).some((value) => isYesTextToggleValue(value));

  if (!zipperIsEnabled) {
    return selectedValueIds;
  }

  const optionsAttribute = session.attributes.find(
    (attribute) => normalize(attribute.name) === "opciones de cremallera",
  );
  const firstOption = optionsAttribute?.values[0];

  if (
    !optionsAttribute ||
    !firstOption ||
    (selectedValueIds[String(optionsAttribute.id)] ?? []).length > 0
  ) {
    return selectedValueIds;
  }

  return {
    ...selectedValueIds,
    [String(optionsAttribute.id)]: [firstOption.id],
  };
}

function getHiddenLowerPocketDependentAttributeIds(
  session: ConfiguratorSession,
  selectedValueIds: Record<string, number[]>,
) {
  const hiddenAttributeIds = new Set<number>();
  const catalog = getProductAssetCatalog(session.graphicManifestKey);
  const lowerPocketModelAttribute =
    session.attributes.find((attribute) =>
      matchesCatalogAttribute(catalog, "lowerPocketModel", attribute),
    ) ??
    findAttributeByName(
      session,
      (name) =>
        name.includes("modelo bolsillo inferior") ||
        (name.includes("bolsillo inferior") && !name.includes("tipo")),
    );

  if (!lowerPocketModelAttribute) {
    return hiddenAttributeIds;
  }

  const noneValueIds = new Set(catalog?.lowerPocketModelNoneValueIds ?? []);
  const selectedModels = getSelectedOptions(
    lowerPocketModelAttribute,
    selectedValueIds,
  );
  const hasConcreteModel = selectedModels.some((value) => {
    const normalizedName = normalize(value.name);

    return !(
      noneValueIds.has(value.id) ||
      (value.sourceValueId !== undefined &&
        noneValueIds.has(value.sourceValueId)) ||
      normalizedName === "ninguno" ||
      normalizedName === "sin seleccion" ||
      normalizedName === "seleccione" ||
      normalizedName.includes("sin bolsillo")
    );
  });

  if (hasConcreteModel) {
    return hiddenAttributeIds;
  }

  for (const attribute of session.attributes) {
    const normalizedName = normalize(attribute.name);
    const isLowerPocketZipperAttribute =
      attribute.id === CONFIGURATOR_ATTRIBUTE_IDS.lowerPocketZipper ||
      (normalizedName.includes("bolsillo") &&
        normalizedName.includes("inferior") &&
        normalizedName.includes("cremallera") &&
        !normalizedName.includes("opciones"));
    const isAuxiliaryPocketTypeAttribute =
      attribute.id === CONFIGURATOR_ATTRIBUTE_IDS.auxiliaryPocketType ||
      isAuxiliaryPocketTypeAttributeName(normalizedName);

    if (isLowerPocketZipperAttribute || isAuxiliaryPocketTypeAttribute) {
      hiddenAttributeIds.add(attribute.id);
    }
  }

  return hiddenAttributeIds;
}

function isNoApplyDependentModelValue(
  value: KneePatchOption | string | undefined,
) {
  const valueName = getOptionName(value);

  if (!valueName) {
    return true;
  }

  const normalizedName = normalize(valueName);

  return (
    normalizedName === "no" ||
    normalizedName.includes("ninguno") ||
    normalizedName.includes("no aplica") ||
    normalizedName.includes("sin parche")
  );
}

function getHiddenKneePatchTypeAttributeIds(
  session: ConfiguratorSession,
  selectedValueIds: Record<string, number[]>,
) {
  const hiddenAttributeIds = new Set<number>();
  const knees: Array<{
    modelId: number;
    typeId: number;
    side: "derecha" | "izquierda";
  }> = [
    {
      modelId: CONFIGURATOR_ATTRIBUTE_IDS.rightKneePatchModel,
      typeId: CONFIGURATOR_ATTRIBUTE_IDS.rightKneePatchType,
      side: "derecha",
    },
    {
      modelId: CONFIGURATOR_ATTRIBUTE_IDS.leftKneePatchModel,
      typeId: CONFIGURATOR_ATTRIBUTE_IDS.leftKneePatchType,
      side: "izquierda",
    },
  ];

  for (const knee of knees) {
    const modelAttribute = findAttributeByIdOrName(
      session,
      knee.modelId,
      (name) => isKneePatchModelAttributeName(name, knee.side),
    );
    const typeAttribute = findAttributeByIdOrName(
      session,
      knee.typeId,
      (name) => isKneePatchTypeAttributeName(name, knee.side),
    );

    if (!modelAttribute || !typeAttribute) {
      continue;
    }

    const selectedModels = getSelectedOptions(
      modelAttribute,
      selectedValueIds,
    );
    const hasApplicableModel = selectedModels.some(
      (value) => !isNoApplyDependentModelValue(value),
    );

    // Mientras el modelo aun no se haya elegido, dejamos visible el tipo para
    // conservar el flujo normal de campos obligatorios. Solo se oculta cuando
    // Odoo ya tiene una seleccion explicita de "No aplica"/"Ninguno".
    if (selectedModels.length > 0 && !hasApplicableModel) {
      hiddenAttributeIds.add(typeAttribute.id);
    }
  }

  // El bolsillo trasero sigue la misma relación modelo → tipo que los dos
  // bolsillos de rodilla. Si Odoo indica una opción explícita de ausencia,
  // no se debe pedir ni mostrar su tipo como si aún existiera un bolsillo.
  const backPocketModelAttribute = findAttributeByIdOrName(
    session,
    CONFIGURATOR_ATTRIBUTE_IDS.backPocketModel,
    (name) => name === "modelo bolsillo trasero",
  );
  const backPocketTypeAttribute = findAttributeByIdOrName(
    session,
    CONFIGURATOR_ATTRIBUTE_IDS.backPocketType,
    (name) => name === "tipo de bolsillo trasero",
  );

  if (backPocketModelAttribute && backPocketTypeAttribute) {
    const selectedModels = getSelectedOptions(
      backPocketModelAttribute,
      selectedValueIds,
    );
    const hasApplicableModel = selectedModels.some(
      (value) => !isNoApplyDependentModelValue(value),
    );

    if (selectedModels.length > 0 && !hasApplicableModel) {
      hiddenAttributeIds.add(backPocketTypeAttribute.id);
    }
  }

  return hiddenAttributeIds;
}

export function embroideryPanelGroups(
  groups: UiAttributeGroup[],
  toggle: UiAttributeGroup,
  selectedValueIds: Record<string, number[]>,
) {
  const selected = selectedValueIds[String(toggle.attributeId)] ?? [];
  if (!toggle.options.some(option => selected.includes(option.id) &&
    isYesTextToggleValue({ ...option, attributeId: toggle.attributeId, attributeName: toggle.label }))) {
    return [];
  }

  // La derivación previa ya aplicó las dependencias de cada ubicación.
  const locations = groups.filter(group => isTextToggleAttributeForAdditionalEmbroidery({
    id: group.attributeId, name: group.label,
  }));
  if (!locations.length) return null;
  return groups.filter(group => locations.includes(group) ||
    getTextStyleDependencyForAttribute({ id: group.attributeId, name: group.label }));
}

function getHiddenAdditionalEmbroideryAttributeIds(
  session: ConfiguratorSession,
  selectedValueIds: Record<string, number[]>,
) {
  const hiddenAttributeIds = new Set<number>();

  const additionalEmbroideryAttribute = findAttributeByIdOrName(
    session,
    CONFIGURATOR_ATTRIBUTE_IDS.additionalEmbroidery,
    (name) => name.includes("bordados") && name.includes("adicionales"),
  );

  if (!additionalEmbroideryAttribute) {
    return hiddenAttributeIds;
  }

  const hasAdditionalEmbroidery = getSelectedOptions(
    additionalEmbroideryAttribute,
    selectedValueIds,
  ).some((value) => isYesTextToggleValue(value));

  if (hasAdditionalEmbroidery) {
    return hiddenAttributeIds;
  }

  for (const attribute of session.attributes) {
    if (!isTextToggleAttributeForAdditionalEmbroidery(attribute)) {
      continue;
    }

    hiddenAttributeIds.add(attribute.id);

    const dependency = textStyleAttributeDependencies.find((item) =>
      normalizedIncludesAll(normalize(attribute.name), item.toggleTerms),
    );

    if (!dependency) {
      continue;
    }

    for (const styleAttribute of findTextStyleAttributes(
      session,
      attribute.id,
      dependency,
    )) {
      hiddenAttributeIds.add(styleAttribute.id);
    }
  }

  return hiddenAttributeIds;
}

function getHiddenAdditionalPantsPocketAttributeIds(
  session: ConfiguratorSession,
  selectedValueIds: Record<string, number[]>,
) {
  const hiddenAttributeIds = new Set<number>();
  const isPantsConfiguration =
    isUniformeSession(session) || normalize(session.graphicManifestKey) === "pantalon";

  if (!isPantsConfiguration) {
    return hiddenAttributeIds;
  }

  const additionalPocketsAttribute = findAttributeByIdOrName(
    session,
    CONFIGURATOR_ATTRIBUTE_IDS.additionalPantsPockets,
    (name) => name.includes("bolsillos adicionales") && name.includes("pantalon"),
  );

  if (!additionalPocketsAttribute) {
    return hiddenAttributeIds;
  }

  const hasAdditionalPockets = getSelectedOptions(
    additionalPocketsAttribute,
    selectedValueIds,
  ).some((value) => isYesTextToggleValue(value));

  if (hasAdditionalPockets) {
    return hiddenAttributeIds;
  }

  const dependentAttributeIds = new Set<number>([
    CONFIGURATOR_ATTRIBUTE_IDS.backPocketModel,
    CONFIGURATOR_ATTRIBUTE_IDS.backPocketType,
    CONFIGURATOR_ATTRIBUTE_IDS.rightKneePatchModel,
    CONFIGURATOR_ATTRIBUTE_IDS.rightKneePatchType,
    CONFIGURATOR_ATTRIBUTE_IDS.leftKneePatchModel,
    CONFIGURATOR_ATTRIBUTE_IDS.leftKneePatchType,
  ]);
  const dependentAttributeNames = new Set([
    "modelo bolsillo trasero",
    "tipo de bolsillo trasero",
    "modelo bolsillo de parche rodilla derecha",
    "tipo de bolsillo de parche rodilla derecha",
    "modelo bolsillo de parche rodilla izquierda",
    "tipo de bolsillo de parche rodilla izquierda",
  ]);

  for (const attribute of session.attributes) {
    if (
      dependentAttributeIds.has(attribute.id) ||
      dependentAttributeNames.has(normalize(attribute.name))
    ) {
      hiddenAttributeIds.add(attribute.id);
    }
  }

  return hiddenAttributeIds;
}

function getHiddenBootZipperAttributeIds(
  session: ConfiguratorSession,
  selectedValueIds: Record<string, number[]>,
) {
  const hiddenAttributeIds = new Set<number>();
  const isPantsConfiguration =
    isUniformeSession(session) ||
    normalize(session.graphicManifestKey) === "pantalon";

  if (!isPantsConfiguration) {
    return hiddenAttributeIds;
  }

  const bootZipperAttribute = findAttributeByIdOrName(
    session,
    CONFIGURATOR_ATTRIBUTE_IDS.bootZipper,
    (name) =>
      name.includes("bota") &&
      name.includes("cremallera") &&
      !isBootTypeAttributeName(name),
  );

  if (!bootZipperAttribute) {
    return hiddenAttributeIds;
  }

  const bootTypeAttribute = findAttributeByIdOrName(
    session,
    CONFIGURATOR_ATTRIBUTE_IDS.bootType,
    isBootTypeAttributeName,
  );
  const hasOpeningWithZipperOption =
    bootTypeAttribute !== undefined &&
    getSelectedOptions(bootTypeAttribute, selectedValueIds).some((value) =>
      isBootOpeningWithZipperOption(value),
    );

  if (!hasOpeningWithZipperOption) {
    hiddenAttributeIds.add(bootZipperAttribute.id);
  }

  return hiddenAttributeIds;
}

function getHiddenBootMeasurementAttributeIds(
  session: ConfiguratorSession,
  selectedValueIds: Record<string, number[]>,
) {
  const hiddenAttributeIds = new Set<number>();
  const bootTypeAttribute = findAttributeByIdOrName(
    session,
    CONFIGURATOR_ATTRIBUTE_IDS.bootType,
    isBootTypeAttributeName,
  );

  if (!bootTypeAttribute) {
    return hiddenAttributeIds;
  }

  const isOriginalBoot = getSelectedOptions(
    bootTypeAttribute,
    selectedValueIds,
  ).some((value) => isOriginalBootValue(value));

  if (!isOriginalBoot) {
    return hiddenAttributeIds;
  }

  for (const attribute of session.attributes) {
    if (
      attribute.id !== bootTypeAttribute.id &&
      (attribute.id === CONFIGURATOR_ATTRIBUTE_IDS.bootLength ||
        attribute.id === CONFIGURATOR_ATTRIBUTE_IDS.bootWidth ||
        isBootMeasurementAttributeName(normalize(attribute.name)))
    ) {
      hiddenAttributeIds.add(attribute.id);
    }
  }

  return hiddenAttributeIds;
}

function getHiddenFixedInvisibleSideZipperAttributeIds(
  session: ConfiguratorSession,
  selectedValueIds: Record<string, number[]>,
) {
  const hiddenAttributeIds = new Set<number>();
  const genderAttribute = findAttributeByIdOrName(
    session,
    CONFIGURATOR_ATTRIBUTE_IDS.gender,
    (name) => name === "genero",
  );
  const isMan = getSelectedOptions(genderAttribute, selectedValueIds).some(
    (value) => normalize(value.name) === "hombre",
  );

  for (const attribute of session.attributes) {
    const normalizedName = normalize(attribute.name);
    const isInvisibleSideZipper =
      normalizedName.includes("cremallera") &&
      normalizedName.includes("lateral") &&
      normalizedName.includes("invisible");

    if (!isInvisibleSideZipper) {
      continue;
    }

    const selectedOptions = getSelectedOptions(attribute, selectedValueIds);
    const isSelectedNo =
      selectedOptions.length > 0 &&
      selectedOptions.every((value) => normalize(value.name) === "no");
    const hasSelectableYesOption = attribute.values.some((value) =>
      isYesTextToggleValue(value),
    );
    const isFixedToNo = isSelectedNo && (!hasSelectableYesOption || isMan);

    // En Hombre Odoo precarga este atributo en "No". No representa una
    // decisión de diseño y no debe ocupar un paso aunque el catálogo también
    // conserve una opción "Sí" para otros flujos. En cualquier género se
    // conserva además el caso histórico con el valor fijo y sin alternativa.
    if (isFixedToNo) {
      hiddenAttributeIds.add(attribute.id);
    }
  }

  return hiddenAttributeIds;
}

function getHiddenConditionalAttributeIds(
  session: ConfiguratorSession,
  selectedValueIds: Record<string, number[]>,
) {
  return new Set([
    ...getHiddenTextStyleAttributeIds(session, selectedValueIds),
    ...getHiddenLowerPocketZipperOptionAttributeIds(
      session,
      selectedValueIds,
    ),
    ...getHiddenLowerPocketDependentAttributeIds(session, selectedValueIds),
    ...getHiddenKneePatchTypeAttributeIds(session, selectedValueIds),
    ...getHiddenAdditionalEmbroideryAttributeIds(session, selectedValueIds),
    ...getHiddenAdditionalPantsPocketAttributeIds(
      session,
      selectedValueIds,
    ),
    ...getHiddenBootZipperAttributeIds(session, selectedValueIds),
    ...getHiddenBootMeasurementAttributeIds(session, selectedValueIds),
    ...getHiddenFixedInvisibleSideZipperAttributeIds(
      session,
      selectedValueIds,
    ),
  ]);
}

function getHiddenGenderAttributeIds(
  session: ConfiguratorSession,
  selectedValueIds: Record<string, number[]>,
) {
  const hiddenAttributeIds = new Set<number>();
  const genderAttribute = findAttributeByIdOrName(
    session,
    CONFIGURATOR_ATTRIBUTE_IDS.gender,
    (name) => name === "genero",
  );

  if (!genderAttribute) {
    return hiddenAttributeIds;
  }

  const isWoman = getSelectedOptions(genderAttribute, selectedValueIds).some(
    (value) =>
      hasSourceValueId(value, CONFIGURATOR_VALUE_IDS.woman) ||
      normalize(value.name) === "mujer",
  );

  if (isWoman) {
    return hiddenAttributeIds;
  }

  for (const attribute of session.attributes) {
    const normalizedName = normalize(attribute.name);
    const normalizedNameWithoutQuestionMarks = normalizedName.replace(
      /[¿?]/g,
      "",
    );

    if (
      attribute.id === 811 ||
      normalizedName === "modelo de blusa" ||
      attribute.id === 144 ||
      normalizedNameWithoutQuestionMarks === "pinzas"
    ) {
      hiddenAttributeIds.add(attribute.id);
    }
  }

  return hiddenAttributeIds;
}

function hasManGenderSelection(
  session: ConfiguratorSession,
  selectedValueIds: Record<string, number[]>,
) {
  const genderAttribute = findAttributeByIdOrName(
    session,
    CONFIGURATOR_ATTRIBUTE_IDS.gender,
    (name) => name === "genero",
  );
  return getSelectedOptions(
    genderAttribute,
    selectedValueIds,
  ).some((value) => {
    const gender = normalize(value.name);
    return gender === "hombre" || gender === "masculino";
  });

}

function getClosedBlouseBaseImageSrc(
  session: ConfiguratorSession,
  selectedValueIds: Record<string, number[]>,
) {
  // La forma masculina es una base independiente con el mismo lienzo y
  // anclajes. Solo se activa ante una selección explícita de Hombre, por lo
  // que pedidos históricos y sesiones sin Género mantienen la silueta actual.
  return hasManGenderSelection(session, selectedValueIds)
    ? BLUSA_MEN_CLOSED_NO_COLLAR_IMAGE_SRC
    : BLUSA_CLOSED_NO_COLLAR_IMAGE_SRC;
}

export function sanitizeSelectedValueIdsForHiddenTextAttributes(
  _session: ConfiguratorSession,
  selectedValueIds: Record<string, number[]>,
) {
  // Conditional visibility is presentational. Keep the values received from
  // Odoo so temporarily hiding and showing an attribute cannot erase them.
  return selectedValueIds;
}

function deriveSingleConfiguratorUi(
  session: ConfiguratorSession,
  selectedValueIds: Record<string, number[]>,
  logoAttachments: Parameters<typeof buildLogoMarker>[1] = {},
  uniformPart?: "blouse" | "pants",
): ConfiguratorUiModel {
  const catalog = getProductAssetCatalog(session.graphicManifestKey);
  const hiddenConditionalAttributeIds = getHiddenConditionalAttributeIds(
    session,
    selectedValueIds,
  );
  const hiddenGenderAttributeIds = getHiddenGenderAttributeIds(
    session,
    selectedValueIds,
  );
  const useMaleNeckOptionImages =
    hasManGenderSelection(session, selectedValueIds) &&
    (session.graphicManifestKey.includes("blusa") || isUniformeSession(session));
  const visibleAttributes = session.attributes.filter(
    (attribute) =>
      !hiddenConditionalAttributeIds.has(attribute.id) &&
      !hiddenGenderAttributeIds.has(attribute.id),
  );
  let groups = visibleAttributes.map((attribute) => {
    const controlType = getControlType(attribute);

    return {
      attributeId: attribute.id,
      label: attribute.name,
      ...(isUniformeSession(session)
        ? { category: getUniformAttributeCategory(attribute.name) }
        : {}),
      helpText: getHelpText(attribute.name),
      controlType,
      selectionMode: attribute.selectionMode,
      options: attribute.values.map((value) => {
        // Odoo conserva miniaturas históricas de Mujer. Para los cinco
        // cuellos disponibles al elegir Hombre, el selector debe mostrar el
        // mismo SVG masculino que renderiza la previsualización final.
        const maleNeckImagePath =
          useMaleNeckOptionImages &&
          catalog &&
          matchesVisualAssetAttributeId(catalog, "neckModel", attribute.id)
            ? getMenBlouseNeckAssetPath(
                isUniformeSession(session) ? "blusa-antifluido-t180" : session.graphicManifestKey,
                value.sourceValueId,
                value.name,
              )
            : undefined;
        const imageSrc =
          controlType === "image"
            ? maleNeckImagePath
              ? `/${maleNeckImagePath}`
              : getOptionImageSource(
                  session.graphicManifestKey,
                  attribute,
                  value,
                )
            : undefined;

        return {
          id: value.id,
          name: value.name,
          ...(value.sourceValueId === undefined ? {} : { sourceValueId: value.sourceValueId }),
          allowsCustomValue: Boolean(value.allowsCustomValue),
          ...(value.colorHex ? { colorHex: value.colorHex } : {}),
          ...(imageSrc ? { imageSrc } : {}),
        };
      }),
    };
  });

  const colorAttribute =
    session.attributes.find(
      (attribute) => matchesCatalogAttribute(catalog, "baseColor", attribute),
    ) ??
    findAttributeByName(session, (name) =>
      name === "color" ||
      (name.includes("color") && !name.includes("vivo")) ||
      name.includes("color de tela base") ||
      name.includes("tela base"),
    );
  const neckAttribute =
    session.attributes.find(
      (attribute) => matchesCatalogAttribute(catalog, "neckModel", attribute),
    ) ??
    findAttributeByName(session, (name) => name.includes("modelo de cuello"));
  const garmentAttribute =
    session.attributes.find(
      (attribute) => matchesCatalogAttribute(catalog, "garmentModel", attribute),
    ) ??
    findAttributeByName(session, (name) =>
      name.includes("modelo de blusa") ||
      name.includes("modelo de pantalon") ||
      name.includes("modelo pantalon"),
    );
  const sleeveModelAttribute = findAttributeByIdOrName(
    session,
    CONFIGURATOR_ATTRIBUTE_IDS.sleeveModel,
    isSleeveModelAttributeName,
  );
  const bootModelAttribute =
    session.attributes.find(
      (attribute) => matchesCatalogAttribute(catalog, "bootModel", attribute),
    ) ??
    findAttributeByName(
      session,
      (name) =>
        name.includes("tipo bota") ||
        name.includes("tipo de bota") ||
        name.includes("modelo bota") ||
        name.includes("modelo de bota"),
    );
  const waistbandModelAttribute =
    session.attributes.find(
      (attribute) => matchesCatalogAttribute(catalog, "waistbandModel", attribute),
    ) ??
    findAttributeByName(
      session,
      (name) =>
        name.includes("cinturilla") ||
        name.includes("pretina") ||
        name.includes("modelo de cintura") ||
        name.includes("modelo cintura"),
    );
  const lowerPocketModelAttribute =
    session.attributes.find(
      (attribute) =>
        matchesCatalogAttribute(catalog, "lowerPocketModel", attribute),
    ) ??
    findAttributeByName(session, (name) =>
      name.includes("modelo bolsillo inferior") ||
      (name.includes("bolsillo inferior") && !name.includes("tipo")),
    );
  const lowerPocketTypeAttribute = getLowerPocketTypeAttribute(session);
  const auxiliaryPocketTypeAttribute = findAttributeByIdOrName(
    session,
    CONFIGURATOR_ATTRIBUTE_IDS.auxiliaryPocketType,
    isAuxiliaryPocketTypeAttributeName,
  );
  const auxiliaryPocketModelAttribute =
    session.attributes.find(
      (attribute) =>
        matchesCatalogAttribute(catalog, "auxiliaryPocketModel", attribute),
    ) ??
    findAttributeByName(session, (name) =>
      name.includes("modelo bolsillo auxiliar"),
    );
  const chestPocketTypeAttribute = findAttributeByIdOrName(
    session,
    CONFIGURATOR_ATTRIBUTE_IDS.chestPocketModel,
    (name) => name.includes("bolsillo de pecho") && !name.includes("bordado"),
  );
  const chestPocketModelAttribute =
    session.attributes.find(
      (attribute) =>
        matchesCatalogAttribute(catalog, "chestPocketModel", attribute),
    ) ??
    findAttributeByName(
      session,
      (name) =>
        name.includes("modelo") &&
        name.includes("bolsillo") &&
        name.includes("pecho"),
    );
  const logoAttribute = findAttributeByIdOrName(
    session,
    CONFIGURATOR_ATTRIBUTE_IDS.logo,
    (name) => name === "logo" || name.includes("logo"),
  );
  const pantsSidePocketAttribute = findAttributeByIdOrName(
    session,
    CONFIGURATOR_ATTRIBUTE_IDS.pantsSidePocket,
    isPantsSidePocketAttributeName,
  );
  const rightKneePatchModelAttribute =
    session.attributes.find(
      (attribute) => attribute.id === PANTS_KNEE_PATCH_ATTRIBUTE_IDS.rightModel,
    ) ??
    findAttributeByName(session, (name) =>
      isKneePatchModelAttributeName(name, "derecha"),
    );
  const leftKneePatchModelAttribute =
    session.attributes.find(
      (attribute) => attribute.id === PANTS_KNEE_PATCH_ATTRIBUTE_IDS.leftModel,
    ) ??
    findAttributeByName(session, (name) =>
      isKneePatchModelAttributeName(name, "izquierda"),
    );
  const rightKneePatchTypeAttribute =
    session.attributes.find(
      (attribute) => attribute.id === PANTS_KNEE_PATCH_ATTRIBUTE_IDS.rightType,
    ) ??
    findAttributeByName(session, (name) =>
      isKneePatchTypeAttributeName(name, "derecha"),
    );
  const leftKneePatchTypeAttribute =
    session.attributes.find(
      (attribute) => attribute.id === PANTS_KNEE_PATCH_ATTRIBUTE_IDS.leftType,
    ) ??
    findAttributeByName(session, (name) =>
      isKneePatchTypeAttributeName(name, "izquierda"),
    );

  const selectedColor = findSelectedValue(colorAttribute, selectedValueIds);
  const selectedGarment = findSelectedValue(garmentAttribute, selectedValueIds);
  const selectedSleeveModel = findSelectedValue(
    sleeveModelAttribute,
    selectedValueIds,
  );
  const selectedBootModel = findSelectedValue(
    bootModelAttribute,
    selectedValueIds,
  );
  const selectedWaistbandModel = findSelectedValue(
    waistbandModelAttribute,
    selectedValueIds,
  );
  const selectedNeck = findSelectedValue(neckAttribute, selectedValueIds);
  const selectedLowerPocketModel = findSelectedValue(
    lowerPocketModelAttribute,
    selectedValueIds,
  );
  const selectedLowerPocketType = findSelectedValue(
    lowerPocketTypeAttribute,
    selectedValueIds,
  );
  const selectedAuxiliaryPocketType = findSelectedValue(
    auxiliaryPocketTypeAttribute,
    selectedValueIds,
  );
  const selectedAuxiliaryPocketModel = findSelectedValue(
    auxiliaryPocketModelAttribute,
    selectedValueIds,
  );
  const selectedChestPocketType = findSelectedValue(
    chestPocketTypeAttribute,
    selectedValueIds,
  );
  const selectedChestPocketModel = findSelectedValue(
    chestPocketModelAttribute,
    selectedValueIds,
  );
  const selectedLogoOptions = getSelectedOptions(logoAttribute, selectedValueIds);
  const activeLogoOptions = selectedLogoOptions.filter(
    (option) => !isNoLogo(option),
  );
  const selectedPantsSidePocketOptions = getSelectedOptions(
    pantsSidePocketAttribute,
    selectedValueIds,
  );
  const rightKneePatchModel = getSelectedOptions(
    rightKneePatchModelAttribute,
    selectedValueIds,
  ).find(resolveKneePatchModel);
  const leftKneePatchModel = getSelectedOptions(
    leftKneePatchModelAttribute,
    selectedValueIds,
  ).find(resolveKneePatchModel);
  const rightKneePatchModelValue = rightKneePatchModel
    ? resolveKneePatchModel(rightKneePatchModel)
    : undefined;
  const leftKneePatchModelValue = leftKneePatchModel
    ? resolveKneePatchModel(leftKneePatchModel)
    : undefined;
  const rightKneePatchType =
    rightKneePatchModelValue &&
    getSelectedOptions(rightKneePatchTypeAttribute, selectedValueIds).find(
      resolveKneePatchType,
    );
  const leftKneePatchType =
    leftKneePatchModelValue &&
    getSelectedOptions(leftKneePatchTypeAttribute, selectedValueIds).find(
      resolveKneePatchType,
    );
  const rightKneePatchTypeValue = rightKneePatchType
    ? resolveKneePatchType(rightKneePatchType)
    : undefined;
  const leftKneePatchTypeValue = leftKneePatchType
    ? resolveKneePatchType(leftKneePatchType)
    : undefined;

  // Sobrepuesto y velcro corresponden al rectangular; lizo también admite
  // el modelo Ribete. El filtro se aplica por lado: elegir un modelo a
  // la izquierda no altera las alternativas de la rodilla derecha.
  for (const [attribute, model] of [
    [rightKneePatchTypeAttribute, rightKneePatchModelValue],
    [leftKneePatchTypeAttribute, leftKneePatchModelValue],
  ] as const) {
    if (!attribute || !model) {
      continue;
    }

    groups = groups.map((group) =>
      group.attributeId === attribute.id
        ? {
            ...group,
            options: group.options.filter((option) => {
              const sourceOption = attribute.values.find(
                (value) => value.id === option.id,
              );
              return !sourceOption || isPantsKneePatchTypeAllowedForModel(
                model,
                resolveKneePatchType(sourceOption),
              );
            }),
          }
        : group,
    );
  }
  const pantsSidePocketType = selectedPantsSidePocketOptions.some((option) =>
    isAsorsaludSidePocket(option),
  )
    ? "asorsalud"
    : selectedPantsSidePocketOptions.some((option) =>
          isDoubleZipperSidePocket(option) ||
          isExternalSidePocket(option) ||
          isOriginalSidePocket(option),
        )
      ? "doubleZipper"
      : undefined;
  const hasLogoSelection = activeLogoOptions.length > 0;
  const lowerPocketLayout = getLowerPocketLayout(session, selectedValueIds);
  const partColorHex = session.graphicManifestKey.includes("blusa")
    ? getPartColorHex(session, selectedValueIds, "blouse")
    : session.graphicManifestKey.includes("pantalon")
      ? getPartColorHex(session, selectedValueIds, "pants")
      : undefined;
  const baseColorHex =
    partColorHex ?? selectedColor?.colorHex ?? "#d8dee9";
  const selectedTrims = getSelectedTrimSections(session, selectedValueIds)
    .filter(section => institutionalTrimAllowed(session.productTemplateId, selectedNeck?.name, section.label))
    .filter(
    (section) => hasActiveNeckModel(selectedNeck) || !isNeckDependentTrimSection(section),
  );
  // Separar los vivos antes de pintar los SVG dinámicos, no solo en la escena final.
  const trimSections = uniformPart === "blouse"
    ? getUniformBlouseTrimSections(selectedTrims)
    : uniformPart === "pants"
      ? getUniformPantsTrimSections(selectedTrims)
      : selectedTrims;
  const dynamicVisualDefinitions = materializeSelectedVisualDefinitions(
    session,
    selectedValueIds,
    session.graphicManifestKey,
    baseColorHex,
    trimSections,
  );
  const dynamicVisualSlots = new Set(
    dynamicVisualDefinitions.map((definition) => definition.slot),
  );
  const hasDynamicNeck = dynamicVisualSlots.has("neck");
  const hasDynamicLowerPocket = dynamicVisualSlots.has("lower_pocket");
  const hasDynamicBoot = dynamicVisualSlots.has("boot");
  const selectedNeckAssetSrc = selectedNeck
    ? getImageSource(session.graphicManifestKey, neckAttribute!, selectedNeck)
    : undefined;
  const catalogNeckImageSrc = !hasDynamicNeck
    ? selectedNeckAssetSrc
    : undefined;
  // Igual que Mujer, una definición dinámica sustituye al recurso estático.
  // Mantener ambos en Hombre duplicaba el cuello en el canvas.
  const maleNeckAssetPath =
    !hasDynamicNeck &&
    selectedNeck &&
    hasManGenderSelection(session, selectedValueIds)
    ? getMenBlouseNeckAssetPath(
        session.graphicManifestKey,
        selectedNeck.sourceValueId,
        selectedNeck.name,
      )
    : undefined;
  const closedBlouseBaseImageSrc = getClosedBlouseBaseImageSrc(
    session,
    selectedValueIds,
  );
  const dynamicBaseSilhouette = dynamicVisualDefinitions.find(
    (definition) => definition.replacesBaseSilhouette,
  );
  const dynamicNeckDefinition = dynamicVisualDefinitions.find(
    (definition) => definition.slot === "neck",
  );
  const dynamicOverlayDefinitions = dynamicVisualDefinitions.filter(
    (definition) => !definition.replacesBaseSilhouette,
  );
  // Estos modelos ya existen en el catálogo y sus SVG completos del editor
  // contienen mangas históricas. Se dibujan sobre la base femenina estable,
  // usando el activo del cuello como ancla de puños, igual que EL HATO.
  const isStableFemaleSleeveAnchor =
    !hasManGenderSelection(session, selectedValueIds) &&
    session.graphicManifestKey.includes("blusa") &&
    [
      "cuello v",
      "jdc",
      "v - dividido",
      "v-dividido",
      "mariposa dividido",
      "cuello alto",
      "20-19",
      "2019",
      "20-20",
      "cruzado",
      "20-21",
      "cirugia",
      "mariposa cruzado",
      "el hato",
    ].includes(
      normalize(selectedNeck?.name ?? ""),
    );
  // La silueta estable no depende de que el cuello venga del editor. También
  // protege los modelos estáticos históricos: sus SVG incluyen una prenda
  // completa con aberturas transparentes en cuello/mangas y, si se usan como
  // base, esas aberturas dejan zonas blancas en algunos WebView móviles.
  const usesStableFemaleBlouseSilhouette = isStableFemaleSleeveAnchor;
  // Un SVG completo del editor no tiene una entrada segura en las tablas
  // históricas por archivo. Esta señal no altera los modelos publicados.
  // CIRUGÍA conserva la base estable, pero sus puños publicados requieren
  // volver a localizar el borde de tinta antes de pintar el vivo. No aplicamos
  // este ajuste a los demás cuellos estables para preservar sus coordenadas
  // ya verificadas.
  const requiresStableSleeveEdgeCorrection =
    normalize(selectedNeck?.name ?? "") === "cirugia";
  const alignDynamicSleeveTrims =
    Boolean(dynamicBaseSilhouette) &&
    (!usesStableFemaleBlouseSilhouette || requiresStableSleeveEdgeCorrection);
  // Estos cuellos conservan una base de blusa estable y aplican solamente su
  // cuello dinámico. Así sus vivos no heredan los polígonos de manga
  // desplazados que vienen en el SVG completo.
  const neckImageSrc = maleNeckAssetPath
    ? `/${maleNeckAssetPath}`
    : usesStableFemaleBlouseSilhouette
      ? dynamicBaseSilhouette?.svgDataUri ?? catalogNeckImageSrc
      : catalogNeckImageSrc;
  const shouldUseClosedBlouseWithoutNeck =
    session.graphicManifestKey.includes("blusa") &&
    (hasDynamicNeck || !neckImageSrc);
  const useMaleBlouseSilhouette =
    hasManGenderSelection(session, selectedValueIds) &&
    session.graphicManifestKey.includes("blusa") &&
    // Todo cuello estático Hombre se compone sobre la base masculina estable.
    // Los SVG masculinos contienen polígonos blancos que, si se dibujan como
    // prenda completa, cubren el color del torso. Esto incluye los valores
    // recuperados por nombre cuando Odoo crea una revisión con ID nuevo.
    // Una definición dinámica sí sustituye la silueta completa y no entra aquí.
    !hasDynamicNeck &&
    Boolean(catalogNeckImageSrc || maleNeckAssetPath);
  const selectedGarmentIsPespunte = isPespunteGarment(selectedGarment);
  const garmentImageSrc = dynamicBaseSilhouette && !usesStableFemaleBlouseSilhouette
    ? dynamicBaseSilhouette.svgDataUri
    : shouldUseClosedBlouseWithoutNeck
      ? closedBlouseBaseImageSrc
    : selectedGarment
    ? getImageSource(session.graphicManifestKey, garmentAttribute!, selectedGarment) ??
      getDefaultImageSource(session.graphicManifestKey)
    : getDefaultImageSource(session.graphicManifestKey);
  const sleeveProfileId = resolveSleeveProfileId(
    selectedNeckAssetSrc,
    garmentImageSrc,
  );
  const selectedGarmentDetailImageSrc = selectedGarment
    ? getGarmentDetailImageSourceForValue(
        session.graphicManifestKey,
        garmentAttribute!.id,
        selectedGarment.id,
        garmentAttribute!.name,
        selectedGarment.name,
        selectedGarment.sourceValueId,
      )
    : undefined;
  const garmentModelDetailImageSrc = selectedGarment
    ? garmentImageSrc === BLUSA_PESPUNTE_MODEL_IMAGE_SRC
      ? undefined
      : shouldUseClosedBlouseWithoutNeck && selectedGarmentIsPespunte
        ? BLUSA_PESPUNTE_STITCHING_DETAIL_IMAGE_SRC
        : selectedGarmentDetailImageSrc
    : undefined;
  const sleeveDetailImageSrc = selectedSleeveModel
    ? getGarmentDetailImageSourceForValue(
        session.graphicManifestKey,
        sleeveModelAttribute!.id,
        selectedSleeveModel.id,
        sleeveModelAttribute!.name,
        selectedSleeveModel.name,
        selectedSleeveModel.sourceValueId,
      )
    : undefined;
  const garmentDetailImageSrcs = compactUnique([
    garmentModelDetailImageSrc,
    sleeveDetailImageSrc,
    ...dynamicOverlayDefinitions.map(
      (definition) => definition.svgDataUri,
    ),
  ]);
  const garmentDetailImageSrc = garmentDetailImageSrcs[0];
  const bootImageSrc = !hasDynamicBoot && selectedBootModel
    ? getBootImageSourceForValue(
        session.graphicManifestKey,
        bootModelAttribute!.id,
        selectedBootModel.id,
        bootModelAttribute!.name,
        selectedBootModel.name,
        selectedBootModel.sourceValueId,
      )
    : undefined;
  const waistbandImageSrc = selectedWaistbandModel
    ? getWaistbandImageSourceForValue(
        session.graphicManifestKey,
        waistbandModelAttribute!.id,
        selectedWaistbandModel.id,
        waistbandModelAttribute!.name,
        selectedWaistbandModel.name,
        selectedWaistbandModel.sourceValueId,
      )
    : undefined;
  const resolvedLowerPocketLayout = hasDynamicLowerPocket
    ? "none"
    : lowerPocketLayout;
  const lowerPocketImageSrc =
    resolvedLowerPocketLayout !== "none" && selectedLowerPocketModel
      ? getImageSource(
          session.graphicManifestKey,
          lowerPocketModelAttribute!,
          selectedLowerPocketModel,
        )
      : undefined;
  const lowerPocketAuxiliaryAddon =
    resolvedLowerPocketLayout !== "none" &&
    supportsLowerPocketAuxiliaryAddon(lowerPocketImageSrc)
      ? getLowerPocketAuxiliaryAddon(
          selectedAuxiliaryPocketType ?? selectedLowerPocketType,
        )
      : undefined;

  const summary = visibleAttributes.flatMap((attribute) => {
    const selected = getSelectedOptions(attribute, selectedValueIds);

    if (selected.length === 0) {
      return [];
    }

    return [
      {
        label: attribute.name,
        value: selected.map((value) => value.name).join(", "),
      },
    ];
  });

  return {
    groups,
    summary,
    previewScene: {
      productName: session.productName,
      baseColorHex,
      garmentImageSrc,
      ...((dynamicBaseSilhouette || isStableFemaleSleeveAnchor) && selectedNeckAssetSrc
        ? { sleeveAnchorSrc: selectedNeckAssetSrc }
        : {}),
      ...(sleeveProfileId ? { sleeveProfileId } : {}),
      ...(dynamicNeckDefinition?.placement.sleeveCalibration
        ? { sleeveCalibration: dynamicNeckDefinition.placement.sleeveCalibration }
        : {}),
      ...((dynamicNeckDefinition?.placement.sleeveTabCalibration ?? session.sharedSleeveTabCalibration)
        ? { sleeveTabCalibration: dynamicNeckDefinition?.placement.sleeveTabCalibration ?? session.sharedSleeveTabCalibration }
        : {}),
      ...(dynamicBaseSilhouette ? { suppressGarmentBaseOutline: true } : {}),
      ...(garmentDetailImageSrc ? { garmentDetailImageSrc } : {}),
      ...(garmentDetailImageSrcs.length > 0 ? { garmentDetailImageSrcs } : {}),
      ...(bootImageSrc ? { bootImageSrc } : {}),
      ...(waistbandImageSrc ? { waistbandImageSrc } : {}),
      ...(pantsSidePocketType ? { pantsSidePocketType } : {}),
      ...(rightKneePatchModelValue
        ? { pantsKneePatchRightModel: rightKneePatchModelValue }
        : {}),
      ...(rightKneePatchTypeValue
        ? { pantsKneePatchRightType: rightKneePatchTypeValue }
        : {}),
      ...(leftKneePatchModelValue
        ? { pantsKneePatchLeftModel: leftKneePatchModelValue }
        : {}),
      ...(leftKneePatchTypeValue
        ? { pantsKneePatchLeftType: leftKneePatchTypeValue }
        : {}),
      neckImageSrc,
      ...(useMaleBlouseSilhouette ? { useMaleBlouseSilhouette: true } : {}),
      ...(usesStableFemaleBlouseSilhouette
        ? { useStableFemaleBlouseSilhouette: true }
        : {}),
      ...(alignDynamicSleeveTrims ? { alignDynamicSleeveTrims: true } : {}),
      // Señal explícita para que canvas-renderer evite duplicar el cuello.
      ...(hasDynamicNeck ? { hasDynamicNeckVisual: true } : {}),
      lowerPocketImageSrc,
      lowerPocketLayout: resolvedLowerPocketLayout,
      ...(lowerPocketAuxiliaryAddon
        ? {
            lowerPocketAuxiliaryAddonKind: lowerPocketAuxiliaryAddon.kind,
            lowerPocketAuxiliaryAddonSide: lowerPocketAuxiliaryAddon.side,
          }
        : {}),
      auxiliaryPocketImageSrc: selectedAuxiliaryPocketModel
        ? getImageSource(
            session.graphicManifestKey,
            auxiliaryPocketModelAttribute!,
            selectedAuxiliaryPocketModel,
          )
        : undefined,
      chestPocketType: selectedChestPocketType?.name,
      chestPocketImageSrc:
        selectedChestPocketModel &&
        !isNoChestPocket(selectedChestPocketModel) &&
        isVisibleChestPocketModel(selectedChestPocketModel.name)
          ? getImageSource(
              session.graphicManifestKey,
              chestPocketModelAttribute!,
              selectedChestPocketModel,
            ) ?? getDefaultChestPocketImageSource(session.graphicManifestKey)
          : undefined,
      logoMarker: hasLogoSelection ? buildLogoMarker(activeLogoOptions, logoAttachments) : undefined,
      trimSections,
    },
    logoSelection:
      logoAttribute && hasLogoSelection
        ? {
            attributeId: logoAttribute.id,
            valueIds: activeLogoOptions.map((option) => option.id),
            label: activeLogoOptions.map((option) => option.name).join(", "),
            placements: activeLogoOptions.map((option) => ({
              valueId: option.id,
              label: option.name,
            })),
          }
        : undefined,
  };
}

export function deriveConfiguratorUi(
  session: ConfiguratorSession,
  selectedValueIds: Record<string, number[]>,
  logoAttachments: Parameters<typeof buildLogoMarker>[1] = logosByPlacement(session.existingLogoAttachments),
): ConfiguratorUiModel {
  const jacket = jacketForTemplate(session.productTemplateId);
  if (jacket) {
    const ui = deriveSingleConfiguratorUi(session, selectedValueIds, logoAttachments);
    return { ...ui, previewScene: { ...ui.previewScene, jacket } };
  }
  if (!isUniformeSession(session)) {
    return deriveSingleConfiguratorUi(session, selectedValueIds, logoAttachments);
  }

  const baseUi = deriveSingleConfiguratorUi(session, selectedValueIds, logoAttachments);
  const blouseUi = deriveSingleConfiguratorUi(
    {
      ...session,
      productName: "Blusa",
      graphicManifestKey: "blusa-antifluido-t180",
    },
    selectedValueIds,
    logoAttachments,
    "blouse",
  );
  const pantsUi = deriveSingleConfiguratorUi(
    {
      ...session,
      productName: "Pantalon",
      graphicManifestKey: "pantalon",
    },
    selectedValueIds,
    {},
    "pants",
  );
  const shouldApplyUniformPespunte = hasUniformPespunteSelection(
    session,
    selectedValueIds,
  );
  const uniformBlouseScene = removePantsKneePatchFromUniformBlouseScene(
    blouseUi.previewScene,
  );
  const uniformPantsScene = ensureUniformPantsSidePocketForTrim(
    pantsUi.previewScene,
  );

  return {
    ...baseUi,
    previewScene: {
      productName: session.productName,
      baseColorHex: baseUi.previewScene.baseColorHex,
      lowerPocketLayout: "none",
      trimSections: [],
      uniformParts: {
        blouse: {
          ...(shouldApplyUniformPespunte
            ? withUniformBlousePespunte(uniformBlouseScene)
            : uniformBlouseScene),
          baseColorHex:
            getPartColorHex(session, selectedValueIds, "blouse") ??
            blouseUi.previewScene.baseColorHex,
        },
        pants: {
          ...(shouldApplyUniformPespunte
            ? withUniformPantsPespunte(uniformPantsScene)
            : uniformPantsScene),
          baseColorHex:
            getPartColorHex(session, selectedValueIds, "pants") ??
            pantsUi.previewScene.baseColorHex,
        },
      },
    },
  };
}

export function computeDisabledValueIds(
  session: ConfiguratorSession,
  selectedValueIds: Record<string, number[]>,
) {
  const selected = new Set<number>(
    Object.values(selectedValueIds).flatMap((valueIds) => valueIds),
  );
  const disabled = new Set<number>();
  const valueOwners = new Map(session.attributes.flatMap((attribute, index) =>
    attribute.values.map((value) => [value.id, { index, selectionMode: attribute.selectionMode }] as const)));
  const isBlockedByEarlierChoice = (candidateId: number, selectedId: number) => {
    const candidate = valueOwners.get(candidateId);
    const blocker = valueOwners.get(selectedId);
    // Unknown metadata keeps conservative symmetric exclusions. Known product
    // attributes follow Odoo's flow order: changing a parent reconciles its
    // dependent children, so a child default must never hide the parent.
    if (!candidate || !blocker) return true;
    if (candidate.index === blocker.index) return candidate.selectionMode !== "single";
    return blocker.index < candidate.index;
  };
  // Género is a primary choice. Downstream sizes/models must adapt to a new
  // gender, rather than trapping the user in the currently selected gender.
  const genderValueIds = new Set(session.attributes
    .filter((attribute) => attribute.id === CONFIGURATOR_ATTRIBUTE_IDS.gender || normalize(attribute.name) === "genero")
    .flatMap((attribute) => attribute.values.map((value) => value.id)));
  const selectedGenderIds = new Set([...genderValueIds].filter((id) => selected.has(id)));
  const neckValueIds = new Set(session.attributes
    .filter((attribute) => [145, 63].includes(attribute.id) ||
      (normalize(attribute.name).includes("modelo") && normalize(attribute.name).includes("cuello")))
    .flatMap((attribute) => attribute.values.map((value) => value.id)));
  const sizeValueIds = new Set(session.attributes
    .filter((attribute) => attribute.id === CONFIGURATOR_ATTRIBUTE_IDS.blouseSize || attribute.id === CONFIGURATOR_ATTRIBUTE_IDS.pantsSize || normalize(attribute.name).includes("talla"))
    .flatMap((attribute) => attribute.values.map((value) => value.id)));
  const selectedSizeUpstreamIds = new Set(session.attributes
    .filter((attribute) => attribute.id === CONFIGURATOR_ATTRIBUTE_IDS.gender || attribute.id === CONFIGURATOR_ATTRIBUTE_IDS.material || normalize(attribute.name) === "color")
    .flatMap((attribute) => attribute.values.filter((value) => selected.has(value.id)).map((value) => value.id)));

  for (const rule of session.exclusions) {
    if (selected.has(rule.sourceValueId) && !selected.has(rule.excludedValueId) && isBlockedByEarlierChoice(rule.excludedValueId, rule.sourceValueId)) {
      disabled.add(rule.excludedValueId);
    }
    if (selected.has(rule.excludedValueId) && !selected.has(rule.sourceValueId) && isBlockedByEarlierChoice(rule.sourceValueId, rule.excludedValueId)) {
      disabled.add(rule.sourceValueId);
    }
  }

  // Ninguno es una opción válida en otros atributos, pero no es un color de vivo.
  for (const attribute of session.attributes) {
    const attributeName = normalize(attribute.name);
    if (!attributeName.includes("color") || !attributeName.includes("vivo")) {
      continue;
    }

    for (const value of attribute.values) {
      const valueName = normalize(value.name);
      if (
        valueName === "ninguno" ||
        valueName === "ninguna" ||
        valueName.includes("no aplica")
      ) {
        disabled.add(value.id);
      }
    }
  }

  for (const id of genderValueIds) {
    disabled.delete(id);
  }
  // Training flow chooses sizes before neck. An unselected/old neck may
  // invalidate a size combination, but must not hide every real size and
  // force the user to choose the neck first. Preserve upstream restrictions.
  for (const id of sizeValueIds) {
    disabled.delete(id);
    if (session.exclusions.some((rule) =>
      (rule.sourceValueId === id && selectedSizeUpstreamIds.has(rule.excludedValueId)) ||
      (rule.excludedValueId === id && selectedSizeUpstreamIds.has(rule.sourceValueId)))) {
      disabled.add(id);
    }
  }
  // Neck availability follows gender; changing it reconciles sizes/details.
  // Selecting a new neck clears incompatible dependent values; those existing
  // values must not prevent choosing a gender-compatible neck in the first place.
  for (const id of neckValueIds) {
    disabled.delete(id);
    if (session.exclusions.some((rule) =>
      (rule.sourceValueId === id && selectedGenderIds.has(rule.excludedValueId)) ||
      (rule.excludedValueId === id && selectedGenderIds.has(rule.sourceValueId)))) {
      disabled.add(id);
    }
  }
  return disabled;
}
