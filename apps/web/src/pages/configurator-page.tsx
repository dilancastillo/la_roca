import { ModelPanel, useOuterwear } from "../features/preview/outerwear";
import { useQueryClient } from "@tanstack/react-query";
import { logoImageSrc, logosByPlacement } from "@repo/shared/logo-preview";
import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from "react";
import type {
  ConfiguratorSession,
  UploadedAttachment,
} from "@repo/shared/schemas/configurator";
import { CONFIGURATOR_ATTRIBUTE_IDS, isRequiredModelPlaceholder } from "@repo/shared/configurator-id-rules";
import { Navigate, useLocation, useNavigate, useParams } from "react-router-dom";
import { logout } from "../features/auth/api";
import { useAuthSession } from "../features/auth/hooks/use-auth-session";
import { AttributeSection } from "../features/configurator/components/attribute-section";
import { LogoUploadSection } from "../features/configurator/components/logo-upload-section";
import { useConfiguratorSession } from "../features/configurator/hooks/use-configurator-session";
import {
  applyLowerPocketZipperDefaultSelection,
  applyBootMeasurementSelections,
  applyDefaultTextStyleSelections,
  computeDisabledValueIds,
  deriveConfiguratorUi,
  embroideryPanelGroups,
  sanitizeSelectedValueIdsForHiddenTextAttributes,
  UNIFORME_PRODUCT_TEMPLATE_ID,
  type UiAttributeGroup,
} from "../features/configurator/lib/derive-configurator-ui";
import {
  applyFirstOptionDefaults,
  sanitizePantsKneePatchTypeSelections,
  sanitizeSelectedValueIdsForExclusions,
} from "../features/configurator/lib/selection-exclusions";
import { configuratorReducer } from "../features/configurator/reducers/configurator-reducer";
import { DesignPreviewCanvas } from "../features/preview/components/design-preview-canvas";
import {
  applyRenderedPreviewUpdate,
  createPreviewSceneKey,
  type RenderedPreview,
} from "../features/preview/rendered-preview";
import { saveDesign } from "../features/save-design/save-design";
import { saveVisualReleaseScenario } from "../features/visual-catalog/api";
import { NeckScopeNotice, getBlouseOnlyNeck } from "../features/visual-catalog/neck-scope-notice";

function formatDateTime(value: string | null) {
  if (!value) {
    return "Aun no generado";
  }

  return new Intl.DateTimeFormat("es-CO", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
}

function normalizeText(value: string) {
  return value
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .trim()
    .toLowerCase();
}

const uniformFields = [
  [CONFIGURATOR_ATTRIBUTE_IDS.gender, "genero"],
  [CONFIGURATOR_ATTRIBUTE_IDS.blouseSize, "talla de blusa"],
  [CONFIGURATOR_ATTRIBUTE_IDS.pantsSize, "talla pantalon"],
  [CONFIGURATOR_ATTRIBUTE_IDS.darts, "pinzas"],
  [CONFIGURATOR_ATTRIBUTE_IDS.additionalEmbroidery, "bordados adicionales"],
] as const;

const missingEmbroidery = "No hay ubicaciones de bordado disponibles para esta combinación. Revisa los atributos en Odoo.";

export function uniformPanelGroups(
  session: Pick<ConfiguratorSession, "graphicManifestKey" | "productTemplateId">,
  groups: UiAttributeGroup[],
  selectedValueIds: Record<string, number[]> = {},
) {
  // La plantilla genérica comparte la ilustración, pero requiere elegir el diseño al vender.
  const manifest = normalizeText(session.graphicManifestKey);
  const individual = session.productTemplateId >= 1360 && session.productTemplateId <= 1371;
  const blouse = individual && session.productTemplateId % 2 === 0 && manifest === "blusa-antifluido-t180";
  const pants = individual && session.productTemplateId % 2 === 1 && manifest === "pantalon";
  if (session.productTemplateId === UNIFORME_PRODUCT_TEMPLATE_ID ||
      (manifest !== "uniforme" && !blouse && !pants)) return groups;

  const base = uniformFields.flatMap(([id, label]) => {
    if (blouse && id === CONFIGURATOR_ATTRIBUTE_IDS.pantsSize) return [];
    if (pants && id !== CONFIGURATOR_ATTRIBUTE_IDS.gender && id !== CONFIGURATOR_ATTRIBUTE_IDS.pantsSize) return [];
    const group = groups.find(item => item.attributeId === id) ??
      groups.find(item => normalizeText(item.label).replace(/[\u00bf?]/g, "") === label);
    return group ? [group] : [];
  });
  const toggle = base.find(group => group.attributeId === CONFIGURATOR_ATTRIBUTE_IDS.additionalEmbroidery ||
    normalizeText(group.label).includes("bordados adicionales"));
  if (!toggle) return base;
  const details = embroideryPanelGroups(groups, toggle, selectedValueIds);
  if (details === null) {
    return base.map(group => group === toggle ? {
      ...group,
      helpText: missingEmbroidery,
    } : group);
  }
  return [...base, ...details];
}

function haveSameSelections(
  left: Record<string, number[]>,
  right: Record<string, number[]>,
) {
  const keys = new Set([...Object.keys(left), ...Object.keys(right)]);

  return Array.from(keys).every((key) => {
    const leftValues = left[key] ?? [];
    const rightValues = right[key] ?? [];
    return (
      leftValues.length === rightValues.length &&
      leftValues.every((valueId, index) => valueId === rightValues[index])
    );
  });
}

export function selectUniformNeck(
  session: Pick<ConfiguratorSession, "productTemplateId" | "attributes">,
  selectedValueIds: Record<string, number[]>,
) {
  let nextSelections = selectedValueIds;
  // Los conjuntos originales no tienen exclusiones de cuello en Odoo.
  const id = session.productTemplateId;
  const nursing = id === 1352 || id === 1362;
  if (nursing || id === 1356 || id === 1370) {
    const gender = session.attributes.find(a => a.id === CONFIGURATOR_ATTRIBUTE_IDS.gender);
    const choice = gender?.values.find(v => selectedValueIds[String(gender.id)]?.includes(v.id));
    const neck = session.attributes.find(a => normalizeText(a.name) === "modelo de cuello");
    const sex = normalizeText(choice?.name ?? "");
    const expected = sex === "hombre" ? (nursing ? "jdc" : "cuello v")
      : sex === "mujer" ? (nursing ? "presillas" : "fisiopracticas") : undefined;
    const value = neck?.values.find(v => normalizeText(v.name) === expected);
    if (neck && value) nextSelections = { ...selectedValueIds, [neck.id]: [value.id] };
  }
  return nextSelections;
}

function synchronizeTextAttributeSelections(
  session: ConfiguratorSession,
  selectedValueIds: Record<string, number[]>,
  preferredValueId?: number,
) {
  let nextSelections = selectUniformNeck(session, selectedValueIds);

  // Una exclusión puede borrar una selección después de haber aplicado los
  // valores por defecto (por ejemplo, al cambiar Mujer por Hombre). Repetir
  // hasta estabilidad garantiza una opción compatible en cada campo simple.
  for (let attempt = 0; attempt <= session.attributes.length; attempt += 1) {
    const kneeCompatibleSelections = sanitizePantsKneePatchTypeSelections(
      session,
      nextSelections,
    );
    const validSelections = sanitizeSelectedValueIdsForExclusions(
      session,
      kneeCompatibleSelections,
      preferredValueId,
    );
    const selectionsWithRequiredDefaults = applyFirstOptionDefaults(
      session,
      validSelections,
    );
    const visibleSelections = sanitizeSelectedValueIdsForHiddenTextAttributes(
      session,
      selectionsWithRequiredDefaults,
    );
    const selectionsWithDefaults = applyDefaultTextStyleSelections(
      session,
      visibleSelections,
    );
    const selectionsWithBootMeasurements = applyBootMeasurementSelections(
      session,
      selectionsWithDefaults,
    );
    const exclusionSanitizedSelections = sanitizeSelectedValueIdsForExclusions(
      session,
      selectionsWithBootMeasurements,
      preferredValueId,
    );
    const sanitizedSelections = sanitizePantsKneePatchTypeSelections(
      session,
      exclusionSanitizedSelections,
    );

    if (haveSameSelections(nextSelections, sanitizedSelections)) {
      return sanitizedSelections;
    }

    nextSelections = sanitizedSelections;
  }

  return nextSelections;
}

function isNoTrimValueName(value: string) {
  return normalizeText(value) === "sin vivos";
}

function isNoLogoValueName(value: string) {
  const normalized = normalizeText(value);
  return (
    normalized === "no" ||
    normalized.includes("sin logo") ||
    normalized.includes("sin seleccion")
  );
}

function isOptionalMultipleSelectionGroup(group: UiAttributeGroup) {
  if (group.selectionMode !== "multiple") {
    return false;
  }

  const label = normalizeText(group.label);

  return label.includes("logo") || (label.includes("seccion") && label.includes("vivo"));
}

function isLowerPocketModelUnselectedGroup(
  group: UiAttributeGroup,
  selectedIds: number[],
) {
  const label = normalizeText(group.label);

  if (
    ![CONFIGURATOR_ATTRIBUTE_IDS.lowerPocketModel, 70].includes(group.attributeId) && (
    !label.includes("modelo") ||
    !label.includes("bolsillo") ||
    !label.includes("inferior"))
  ) {
    return false;
  }

  return selectedIds.some((selectedId) =>
    group.options.some(
      (option) =>
        option.id === selectedId && normalizeText(option.name) === "sin seleccion",
    ),
  );
}

function requiresConcreteSelection(group: UiAttributeGroup) {
  const label = normalizeText(group.label);

  return ([CONFIGURATOR_ATTRIBUTE_IDS.baseColor, CONFIGURATOR_ATTRIBUTE_IDS.blouseSize, CONFIGURATOR_ATTRIBUTE_IDS.pantsSize] as number[]).includes(group.attributeId) ||
    label.includes("color") || label.includes("talla");
}

function hasIncompleteSelection(
  group: UiAttributeGroup,
  selectedIds: number[],
) {
  return group.options.some((option) =>
    selectedIds.includes(option.id) && (
      isRequiredModelPlaceholder(group.attributeId, group.label, option) ||
      (requiresConcreteSelection(group) && normalizeText(option.name) === "ninguno")
    ),
  );
}

function isGroupComplete(
  group: UiAttributeGroup,
  selectedValueIds: Record<string, number[]>,
) {
  const selectedIds = selectedValueIds[String(group.attributeId)] ?? [];
  const validSelectedIds = selectedIds.filter((id) =>
    group.options.some((option) => option.id === id),
  );

  return (
    isOptionalMultipleSelectionGroup(group) ||
    (validSelectedIds.length > 0 &&
      !isLowerPocketModelUnselectedGroup(group, validSelectedIds) &&
      !hasIncompleteSelection(group, validSelectedIds))
  );
}

export function getMissingRequiredSelectionGroups(
  groups: UiAttributeGroup[],
  selectedValueIds: Record<string, number[]>,
) {
  return groups.filter((group) => !isGroupComplete(group, selectedValueIds));
}

export function getTextGroupsWithContent(
  groups: UiAttributeGroup[],
  selectedValueIds: Record<string, number[]>,
  customValuesByValueId: Record<string, string>,
) {
  return new Set(
    groups
      .filter((group) => {
        const label = normalizeText(group.label);
        if (
          !label.includes("texto") &&
          !label.includes("talla") &&
          !label.includes("pespunte")
        ) {
          return false;
        }

        const selectedIds = new Set(
          selectedValueIds[String(group.attributeId)] ?? [],
        );
        return group.options.some(
          (option) =>
            option.allowsCustomValue &&
            selectedIds.has(option.id) &&
            Boolean(customValuesByValueId[String(option.id)]?.trim()),
        );
      })
      .map((group) => group.attributeId),
  );
}

function shouldKeepSectionOpenAfterSelection(
  group: UiAttributeGroup,
  selectedValueId?: number,
) {
  if (
    selectedValueId !== undefined &&
    group.options.some(
      (option) => option.id === selectedValueId && option.allowsCustomValue,
    )
  ) {
    return true;
  }

  if (group.controlType === "color" || group.controlType === "image") {
    return true;
  }

  return group.selectionMode === "multiple";
}

type MissingCustomValue = {
  attributeId: number;
  attributeLabel: string;
  optionName: string;
  valueId: number;
};

function isOptionalBootOpeningCustomValue(
  session: ConfiguratorSession,
  group: UiAttributeGroup,
  option: UiAttributeGroup["options"][number],
) {
  const productKey = normalizeText(session.graphicManifestKey);
  const isPantsConfiguration =
    productKey === "pantalon" || productKey === "uniforme";
  const isBootType = normalizeText(group.label) === "tipo bota";
  const optionName = normalizeText(option.name);

  return (
    isPantsConfiguration &&
    isBootType &&
    (optionName === "abertura frontal" || optionName === "abertura lateral")
  );
}

function isOptionalPantsSizeCustomValue(
  session: ConfiguratorSession,
  group: UiAttributeGroup,
) {
  const productKey = normalizeText(session.graphicManifestKey);
  const isPantsConfiguration =
    productKey === "pantalon" || productKey === "uniforme";
  const groupLabel = normalizeText(group.label);

  return (
    isPantsConfiguration &&
    groupLabel.includes("talla") &&
    groupLabel.includes("pantalon")
  );
}

function isOptionalBlouseSizeCustomValue(
  session: ConfiguratorSession,
  group: UiAttributeGroup,
) {
  const productKey = normalizeText(session.graphicManifestKey);
  const isBlouseConfiguration =
    productKey === "uniforme" || productKey.includes("blusa");
  const groupLabel = normalizeText(group.label);

  return (
    isBlouseConfiguration &&
    groupLabel.includes("talla") &&
    groupLabel.includes("blusa")
  );
}

function getMissingCustomValues(
  session: ConfiguratorSession,
  groups: UiAttributeGroup[],
  selectedValueIds: Record<string, number[]>,
  customValuesByValueId: Record<string, string>,
) {
  const missing: MissingCustomValue[] = [];

  for (const group of groups) {
    const selectedIds = new Set(selectedValueIds[String(group.attributeId)] ?? []);

    for (const option of group.options) {
      if (!option.allowsCustomValue || !selectedIds.has(option.id)) {
        continue;
      }

      if (
        isOptionalBootOpeningCustomValue(session, group, option) ||
        isOptionalPantsSizeCustomValue(session, group) ||
        isOptionalBlouseSizeCustomValue(session, group)
      ) {
        continue;
      }

      const customValue = customValuesByValueId[String(option.id)] ?? "";

      if (customValue.trim().length === 0) {
        missing.push({
          attributeId: group.attributeId,
          attributeLabel: group.label,
          optionName: option.name,
          valueId: option.id,
        });
      }
    }
  }

  return missing;
}

const LOGO_ATTACHMENT_MAX_BYTES = 2 * 1024 * 1024;
const LOGO_ATTACHMENT_ACCEPT = "image/png,image/jpeg,image/webp,image/svg+xml";

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();

    reader.addEventListener("load", () => {
      const result = reader.result;

      if (typeof result !== "string") {
        reject(new Error("No se pudo leer la imagen del logo."));
        return;
      }

      resolve(result.includes(",") ? result.split(",").pop() ?? "" : result);
    });
    reader.addEventListener("error", () => {
      reject(new Error("No se pudo leer la imagen del logo."));
    });
    reader.readAsDataURL(file);
  });
}

type ConfiguratorPageProps = {
  catalogPreview?: boolean;
};

type LaboratoryView = "candidate" | "baseline" | "compare";

export function ConfiguratorPage({ catalogPreview = false }: ConfiguratorPageProps) {
  const { saleOrderLineId, visualReleaseId } = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const authQuery = useAuthSession();
  const lineId = Number(saleOrderLineId);
  const outerwear = useOuterwear(lineId);
  const scenarioId = new URLSearchParams(location.search).get("scenario") ?? undefined;

  const [state, dispatch] = useReducer(configuratorReducer, {
    selectedValueIds: {},
    customValuesByValueId: {},
  });
  const [currentPreview, setCurrentPreview] = useState<RenderedPreview | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [laboratoryView, setLaboratoryView] = useState<LaboratoryView>("candidate");
  const [scenarioName, setScenarioName] = useState(
    scenarioId ? "Escenario recuperado" : `Prueba linea ${saleOrderLineId ?? ""}`,
  );
  const [logoEdits, setLogoEdits] = useState<{
    lineId: number;
    files: Record<number, UploadedAttachment>;
  } | null>(null);
  const pendingLogos = useRef(new Map<number, File>());
  const [logoUploadError, setLogoUploadError] = useState<string | null>(null);
  const [isLogoUploadExpanded, setIsLogoUploadExpanded] = useState(true);
  const [isLogoUploadActive, setIsLogoUploadActive] = useState(false);
  const [expandedAttributeId, setExpandedAttributeId] = useState<number | null>(null);
  const [invalidCustomValueIds, setInvalidCustomValueIds] = useState<Set<number>>(
    () => new Set<number>(),
  );
  const [areNoticesExpanded, setAreNoticesExpanded] = useState(false);
  const [lastEditedAttributeId, setLastEditedAttributeId] = useState<number | null>(
    null,
  );
  const attributeSectionRefs = useRef(new Map<number, HTMLDivElement>());
  const logoUploadSectionRef = useRef<HTMLDivElement | null>(null);
  const configuratorPanelRef = useRef<HTMLElement | null>(null);
  const scrollFrameRef = useRef<number | null>(null);
  const hasInitializedExpandedAttributeRef = useRef(false);
  const latestPreviewSceneKeyRef = useRef("");
  const previousLineIdRef = useRef<number | null>(null);
  const previousLogoSelectionKeyRef = useRef("");

  const nextUrl = `/login?next=${encodeURIComponent(location.pathname)}`;
  const hasValidReleaseId = Boolean(catalogPreview && visualReleaseId);
  const sessionQuery = useConfiguratorSession(lineId, Boolean(authQuery.data), {
    ...(visualReleaseId ? { visualReleaseId } : {}),
    view: "candidate",
    ...(scenarioId ? { scenarioId } : {}),
  });
  const baselineSessionQuery = useConfiguratorSession(
    lineId,
    Boolean(authQuery.data && hasValidReleaseId),
    {
      ...(visualReleaseId ? { visualReleaseId } : {}),
      view: "baseline",
      ...(scenarioId ? { scenarioId } : {}),
    },
  );

  useEffect(() => {
    if (!sessionQuery.data || sessionQuery.isFetching) {
      return;
    }

    dispatch({
      type: "INITIALIZE",
      value: {
        selectedValueIds: synchronizeTextAttributeSelections(
          sessionQuery.data,
          sessionQuery.data.selectedValueIds,
        ),
        customValuesByValueId: sessionQuery.data.customValuesByValueId ?? {},
      },
    });
    setInvalidCustomValueIds(new Set());
  }, [lineId, sessionQuery.data, sessionQuery.isFetching]);

  // Una copia de Odoo puede traer imágenes. Cada edición pertenece solo a su línea.
  const savedLogos = useMemo(
    () => logosByPlacement(sessionQuery.data?.existingLogoAttachments),
    [sessionQuery.data?.existingLogoAttachments],
  );
  const logoAttachments = logoEdits?.lineId === lineId ? logoEdits.files : savedLogos;
  function setLogoAttachments(update: (current: Record<number, UploadedAttachment>) => Record<number, UploadedAttachment>) {
    setLogoEdits((current) => ({
      lineId,
      files: update(current?.lineId === lineId ? current.files : savedLogos),
    }));
  }

  const uiModel = useMemo(() => {
    if (!sessionQuery.data) {
      return null;
    }

    const model = deriveConfiguratorUi(sessionQuery.data, state.selectedValueIds, logoAttachments);
    if (catalogPreview) return model;

    // El filtro solo afecta al panel de ventas. La vista previa y el guardado usan la selección completa.
    return { ...model, groups: uniformPanelGroups(sessionQuery.data, model.groups, state.selectedValueIds) };
  }, [catalogPreview, sessionQuery.data, state.selectedValueIds, logoAttachments]);

  const baselineUiModel = useMemo(() => {
    if (!catalogPreview || !baselineSessionQuery.data) {
      return null;
    }

    return deriveConfiguratorUi(
      baselineSessionQuery.data,
      state.selectedValueIds,
      logoAttachments,
    );
  }, [baselineSessionQuery.data, catalogPreview, state.selectedValueIds, logoAttachments]);

  useEffect(() => {
    if (uiModel?.logoSelection) {
      return;
    }

    pendingLogos.current.clear();
    setLogoEdits(null);
    setLogoUploadError(null);
    setIsLogoUploadActive(false);
    setIsLogoUploadExpanded(true);
    previousLogoSelectionKeyRef.current = "";
  }, [uiModel?.logoSelection]);

  useEffect(() => {
    if (!uiModel?.logoSelection) {
      return;
    }

    const selectionKey = `${uiModel.logoSelection.attributeId}:${uiModel.logoSelection.valueIds.join(",")}`;

    if (selectionKey === previousLogoSelectionKeyRef.current) {
      return;
    }

    previousLogoSelectionKeyRef.current = selectionKey;
    setIsLogoUploadExpanded(true);
    setIsLogoUploadActive(false);
  }, [uiModel?.logoSelection]);

  const previewSceneKey = useMemo(
    () => (uiModel ? createPreviewSceneKey(uiModel.previewScene) : ""),
    [uiModel],
  );
  const baselinePreviewSceneKey = useMemo(
    () =>
      baselineUiModel
        ? createPreviewSceneKey(baselineUiModel.previewScene)
        : "",
    [baselineUiModel],
  );

  useEffect(() => {
    latestPreviewSceneKeyRef.current = previewSceneKey;
  }, [previewSceneKey]);

  useEffect(() => {
    if (previousLineIdRef.current === lineId) {
      return;
    }

    previousLineIdRef.current = lineId;
    pendingLogos.current.clear();
    setLogoEdits(null);
    hasInitializedExpandedAttributeRef.current = false;
    setExpandedAttributeId(null);
    setLastEditedAttributeId(null);
    setIsLogoUploadActive(false);
    setIsLogoUploadExpanded(true);
    setInvalidCustomValueIds(new Set());
    setCurrentPreview(null);
  }, [lineId]);

  const handleBlobReady = useCallback((renderKey: string, blob: Blob | null) => {
    setCurrentPreview((current) =>
      applyRenderedPreviewUpdate(
        current,
        latestPreviewSceneKeyRef.current,
        renderKey,
        blob,
      ),
    );
  }, []);

  const disabledValueIds = useMemo(() => {
    if (!sessionQuery.data) {
      return new Set<number>();
    }

    return computeDisabledValueIds(sessionQuery.data, state.selectedValueIds);
  }, [sessionQuery.data, state.selectedValueIds]);

  // Los textos ya diligenciados son información útil al reabrir un diseño:
  // se muestran desplegados sin convertir los campos vacíos en espacio muerto.
  // Al borrar el último texto, el Set se actualiza y el grupo se contrae.
  const textGroupsWithContent = useMemo(
    () =>
      uiModel
        ? getTextGroupsWithContent(
            uiModel.groups,
            state.selectedValueIds,
            state.customValuesByValueId,
          )
        : new Set<number>(),
    [uiModel, state.customValuesByValueId, state.selectedValueIds],
  );

  useEffect(() => {
    if (!uiModel || uiModel.groups.length === 0) {
      return;
    }

    const firstIncompleteGroup =
      uiModel.groups.find(
        (group) => !isGroupComplete(group, state.selectedValueIds),
      ) ?? uiModel.groups[0];

    const expandedStillExists = uiModel.groups.some(
      (group) => group.attributeId === expandedAttributeId,
    );
    const lastEditedStillExists = uiModel.groups.some(
      (group) => group.attributeId === lastEditedAttributeId,
    );

    if (!hasInitializedExpandedAttributeRef.current) {
      hasInitializedExpandedAttributeRef.current = true;
      setExpandedAttributeId(firstIncompleteGroup?.attributeId ?? null);
      return;
    }

    if (expandedAttributeId !== null && !expandedStillExists) {
      setExpandedAttributeId(null);
    }

    if (lastEditedAttributeId !== null && !lastEditedStillExists) {
      setLastEditedAttributeId(null);
    }
  }, [
    expandedAttributeId,
    lastEditedAttributeId,
    state.customValuesByValueId,
    state.selectedValueIds,
    uiModel,
  ]);

  useEffect(
    () => () => {
      if (scrollFrameRef.current !== null) {
        window.cancelAnimationFrame(scrollFrameRef.current);
      }
    },
    [],
  );

  if (!Number.isFinite(lineId) || lineId <= 0) {
    return (
      <main className="page-state">
        <h1>Linea invalida</h1>
        <p>Verifica el enlace de la linea y vuelve a abrir el configurador.</p>
      </main>
    );
  }

  if (authQuery.isLoading) {
    return (
      <main className="page-state">
        <h1>Preparando acceso</h1>
        <p>Estamos validando tu sesion.</p>
      </main>
    );
  }

  if (authQuery.isError || !authQuery.data) {
    return <Navigate to={nextUrl} replace />;
  }

  if (catalogPreview && !authQuery.data.user.isAdmin) {
    return (
      <main className="page-state">
        <h1>Acceso restringido</h1>
        <p>El laboratorio visual esta disponible solo para administradores.</p>
      </main>
    );
  }

  if (catalogPreview && !visualReleaseId) {
    return (
      <main className="page-state">
        <h1>Release invalida</h1>
        <p>Vuelve al catalogo y abre nuevamente el laboratorio.</p>
      </main>
    );
  }

  if (sessionQuery.isError) {
    const errorMessage =
      sessionQuery.error instanceof Error
        ? sessionQuery.error.message
        : "Revisa la conexion con Odoo o valida que la linea siga disponible.";

    return (
      <main className="page-state">
        <h1>No se pudo cargar la linea</h1>
        <p>{errorMessage}</p>
      </main>
    );
  }

  if (catalogPreview && baselineSessionQuery.isError) {
    const errorMessage =
      baselineSessionQuery.error instanceof Error
        ? baselineSessionQuery.error.message
        : "No se pudo reconstruir la base de la candidata para comparar.";

    return (
      <main className="page-state">
        <h1>No se pudo cargar la comparacion</h1>
        <p>{errorMessage}</p>
      </main>
    );
  }

  if (
    sessionQuery.isLoading ||
    sessionQuery.isFetching ||
    !uiModel ||
    !sessionQuery.data ||
    (catalogPreview &&
      (baselineSessionQuery.isLoading ||
        baselineSessionQuery.isFetching ||
        !baselineUiModel))
  ) {
    return (
      <main className="page-state">
        <h1>Cargando configurador</h1>
        <p>Estamos reconstruyendo los atributos y el diseno de la linea.</p>
      </main>
    );
  }

  const session = sessionQuery.data;
  const blouseOnlyNeck = catalogPreview && laboratoryView !== "baseline"
    ? getBlouseOnlyNeck(session, state.selectedValueIds)
    : undefined;
  const ui = uiModel;
  const isReadOnly = catalogPreview
    ? false
    : !session.status.canEdit || session.status.isLocked;
  const completedGroups = ui.groups.filter(
    (group) => isGroupComplete(group, state.selectedValueIds),
  ).length;
  const hasLogoUploadStep = ui.groups.some(group => group.attributeId === ui.logoSelection?.attributeId);
  const totalSteps = ui.groups.length + (hasLogoUploadStep ? 1 : 0);
  const completedSteps =
    completedGroups +
    (hasLogoUploadStep ? 1 : 0);
  const firstIncompleteGroup =
    ui.groups.find(
      (group) => !isGroupComplete(group, state.selectedValueIds),
    ) ?? null;
  const activeAttributeId =
    expandedAttributeId ??
    lastEditedAttributeId ??
    firstIncompleteGroup?.attributeId ??
    ui.groups[0]?.attributeId ??
    null;
  const activeGroupIndex =
    activeAttributeId === null
      ? -1
      : ui.groups.findIndex((group) => group.attributeId === activeAttributeId);
  const activeGroup = activeGroupIndex >= 0 ? ui.groups[activeGroupIndex] : null;
  const logoAttributeIndex = ui.logoSelection
    ? ui.groups.findIndex(
        (group) => group.attributeId === ui.logoSelection?.attributeId,
      )
    : -1;
  const activeStepIndex = isLogoUploadActive
    ? logoAttributeIndex + 1
    : activeGroupIndex +
      (hasLogoUploadStep &&
      logoAttributeIndex >= 0 &&
      activeGroupIndex > logoAttributeIndex
        ? 1
        : 0);
  const activeStepLabel = isLogoUploadActive
    ? "Imagen de logo"
    : activeGroup?.label;
  const activeStepSelection = isLogoUploadActive
    ? ui.logoSelection
      ? `${Object.keys(logoAttachments).length}/3 imágenes cargadas`
      : "Pendiente de cargar"
    : activeGroup
      ? getSelectionLabel(activeGroup.attributeId)
      : "";
  const completionPercent =
    totalSteps > 0 ? Math.round((completedSteps / totalSteps) * 100) : 0;
  const hasNotices = session.warnings.length > 0 || isReadOnly;
  const noticeHeadline = isReadOnly
    ? "Modo lectura activo"
    : session.warnings[0] ?? "Advertencias de sincronizacion";

  function getSelectionLabel(attributeId: number) {
    const group = ui.groups.find((item) => item.attributeId === attributeId);
    if (!group) {
      return "Sin seleccion";
    }

    const selectedIds = state.selectedValueIds[String(attributeId)] ?? [];

    if (selectedIds.length === 0) {
      return "Sin seleccion";
    }

    const selectedOptions = group.options.filter((option) =>
      selectedIds.includes(option.id),
    );

    if (selectedOptions.length <= 2) {
      return selectedOptions.map((option) => option.name).join(" · ");
    }

    const [first, second] = selectedOptions;
    return `${first?.name ?? "Seleccionado"} · ${second?.name ?? ""} +${
      selectedOptions.length - 2
    }`.trim();
  }

  function collapseAfterSelection(attributeId: number, selectedValueId?: number) {
    const group = ui.groups.find((item) => item.attributeId === attributeId);

    if (!group || shouldKeepSectionOpenAfterSelection(group, selectedValueId)) {
      return;
    }

    setExpandedAttributeId(null);
    scheduleAttributeScroll(attributeId);
  }

  function scrollAttributeIntoConfiguratorPanel(attributeId: number) {
    const scrollContainer = configuratorPanelRef.current;
    const targetSection = attributeSectionRefs.current.get(attributeId);

    if (!scrollContainer || !targetSection) {
      return;
    }

    if (scrollContainer.scrollHeight <= scrollContainer.clientHeight + 1) {
      targetSection.scrollIntoView({ behavior: "auto", block: "start" });
      return;
    }

    const containerRect = scrollContainer.getBoundingClientRect();
    const targetRect = targetSection.getBoundingClientRect();
    const targetTop =
      scrollContainer.scrollTop + targetRect.top - containerRect.top - 8;

    scrollContainer.scrollTo({
      top: Math.max(0, targetTop),
      behavior: "auto",
    });
  }

  function scheduleAttributeScroll(attributeId: number) {
    if (scrollFrameRef.current !== null) {
      window.cancelAnimationFrame(scrollFrameRef.current);
    }

    scrollFrameRef.current = window.requestAnimationFrame(() => {
      scrollFrameRef.current = window.requestAnimationFrame(() => {
        scrollFrameRef.current = null;
        scrollAttributeIntoConfiguratorPanel(attributeId);
      });
    });
  }

  function scheduleLogoUploadScroll() {
    if (scrollFrameRef.current !== null) {
      window.cancelAnimationFrame(scrollFrameRef.current);
    }

    scrollFrameRef.current = window.requestAnimationFrame(() => {
      scrollFrameRef.current = window.requestAnimationFrame(() => {
        scrollFrameRef.current = null;
        const scrollContainer = configuratorPanelRef.current;
        const targetSection = logoUploadSectionRef.current;

        if (!scrollContainer || !targetSection) {
          return;
        }

        const containerRect = scrollContainer.getBoundingClientRect();
        const targetRect = targetSection.getBoundingClientRect();
        const targetTop =
          scrollContainer.scrollTop + targetRect.top - containerRect.top - 8;

        scrollContainer.scrollTo({
          top: Math.max(0, targetTop),
          behavior: "auto",
        });
      });
    });
  }

  function handleAttributeExpandToggle(attributeId: number) {
    const shouldExpand = expandedAttributeId !== attributeId;

    setExpandedAttributeId(shouldExpand ? attributeId : null);
    setIsLogoUploadActive(false);

    if (shouldExpand) {
      setLastEditedAttributeId(attributeId);
      scheduleAttributeScroll(attributeId);
    }
  }

  function handleSingleSelect(attributeId: number, valueId: number) {
    // A validation message can refer to a field that becomes hidden by this
    // selection (for example, zipper options after choosing "No"). Do not
    // leave that stale message on screen while the new state is being used.
    setSaveError(null);
    setLastEditedAttributeId(attributeId);
    setIsLogoUploadActive(false);
    const nextSelectedValueIds = {
      ...state.selectedValueIds,
      [String(attributeId)]: [valueId],
    };
    const selectedWithZipperDefault = applyLowerPocketZipperDefaultSelection(
      session,
      nextSelectedValueIds,
      attributeId,
    );
    const sanitizedSelectedValueIds = synchronizeTextAttributeSelections(
      session,
      selectedWithZipperDefault,
      valueId,
    );

    dispatch({
      type: "SET_SELECTIONS",
      value: sanitizedSelectedValueIds,
    });
    collapseAfterSelection(attributeId, valueId);
  }

  function handleMultiToggle(attributeId: number, valueId: number) {
    setSaveError(null);
    setLastEditedAttributeId(attributeId);
    setIsLogoUploadActive(false);
    const key = String(attributeId);
    const group = ui.groups.find((item) => item.attributeId === attributeId);
    const toggledOption = group?.options.find((option) => option.id === valueId);
    const noTrimOption = group?.options.find((option) =>
      isNoTrimValueName(option.name),
    );
    const noLogoOption = group?.options.find((option) =>
      isNoLogoValueName(option.name),
    );
    const current = new Set(state.selectedValueIds[key] ?? []);
    const isSelecting = !current.has(valueId);
    const isLogoGroup = attributeId === CONFIGURATOR_ATTRIBUTE_IDS.logo;

    const selectedLogoLocations = isLogoGroup
      ? Array.from(current).filter((selectedValueId) => selectedValueId !== noLogoOption?.id)
      : [];

    if (
      isLogoGroup &&
      isSelecting &&
      toggledOption &&
      !isNoLogoValueName(toggledOption.name) &&
      selectedLogoLocations.length >= 3
    ) {
      setLogoUploadError(
        "Solo puedes seleccionar hasta tres ubicaciones de logo. Desmarca una ubicación antes de seleccionar otra.",
      );
      setExpandedAttributeId(attributeId);
      setIsLogoUploadExpanded(true);
      setIsLogoUploadActive(true);
      return;
    }

    if (isSelecting) {
      current.add(valueId);
    } else {
      current.delete(valueId);
    }

    if (
      isSelecting &&
      toggledOption &&
      (isNoTrimValueName(toggledOption.name) ||
        (isLogoGroup && isNoLogoValueName(toggledOption.name)))
    ) {
      current.clear();
      current.add(valueId);
    } else if (isSelecting && noTrimOption) {
      current.delete(noTrimOption.id);
    } else if (isSelecting && isLogoGroup && noLogoOption) {
      current.delete(noLogoOption.id);
    }

    const nextSelectedValueIds = {
      ...state.selectedValueIds,
      [key]: Array.from(current),
    };

    dispatch({
      type: "SET_SELECTIONS",
      value: synchronizeTextAttributeSelections(
        session,
        nextSelectedValueIds,
        isSelecting ? valueId : undefined,
      ),
    });
    if (isLogoGroup) {
      setExpandedAttributeId(attributeId);
      setIsLogoUploadExpanded(true);
      setIsLogoUploadActive(false);
      return;
    }

    collapseAfterSelection(attributeId, isSelecting ? valueId : undefined);
  }

  function handleCustomValueChange(valueId: number, value: string) {
    dispatch({ type: "SET_CUSTOM_VALUE", valueId, value });
    setInvalidCustomValueIds((current) => {
      if (!current.has(valueId)) {
        return current;
      }

      const next = new Set(current);

      if (value.trim().length > 0) {
        next.delete(valueId);
      }

      return next;
    });
  }

  async function handleLogoFileChange(placementValueId: number, event: React.ChangeEvent<HTMLInputElement>) {
    const [file] = Array.from(event.currentTarget.files ?? []);
    event.currentTarget.value = "";
    setLogoUploadError(null);
    setSaveError(null);
    setIsLogoUploadActive(true);

    if (!file) {
      return;
    }

    if (!LOGO_ATTACHMENT_ACCEPT.split(",").includes(file.type)) {
      setLogoUploadError("Carga un archivo de imagen valido para el logo.");
      return;
    }

    if (file.size > LOGO_ATTACHMENT_MAX_BYTES) {
      setLogoUploadError("La imagen del logo debe pesar maximo 2 MB.");
      return;
    }

    const pending = pendingLogos.current;
    pending.set(placementValueId, file);
    try {
      const attachment = {
        filename: file.name,
        mimeType: file.type,
        dataBase64: await readFileAsBase64(file),
      };
      const src = logoImageSrc(attachment);
      if (!src) throw new Error("La imagen del logo está vacía o tiene un formato inválido.");
      const image = new Image();
      image.src = src;
      await image.decode().catch(() => { throw new Error("No se pudo abrir la imagen del logo."); });
      if (pending.get(placementValueId) !== file) return;
      setLogoAttachments((current) => ({ ...current, [placementValueId]: attachment }));
    } catch (error) {
      if (pending.get(placementValueId) !== file) return;
      setLogoUploadError(
        error instanceof Error
          ? error.message
          : "No se pudo leer la imagen del logo.",
      );
    } finally {
      if (pending.get(placementValueId) === file) pending.delete(placementValueId);
    }
  }

  async function handleSave(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaveMessage(null);
    setSaveError(null);
    if (pendingLogos.current.size) {
      setSaveError("Espera a que termine de cargar el logo antes de guardar.");
      return;
    }

    if (isReadOnly) {
      setSaveError("La linea esta en modo lectura y no acepta nuevos cambios.");
      return;
    }

    const selectedValueIdsForSave = synchronizeTextAttributeSelections(
      session,
      state.selectedValueIds,
    );
    // La elección puede ocultar dependencias (por ejemplo Largo/Ancho cuando
    // Tipo bota es Original). Validar la UI reconstruida evita reclamar un
    // campo que ya no corresponde a la variante que se va a guardar.
    const uiForSave = deriveConfiguratorUi(session, selectedValueIdsForSave);
    const invalidEmbroidery = uniformPanelGroups(session, uiForSave.groups, selectedValueIdsForSave)
      .find(group => group.helpText === missingEmbroidery);
    if (invalidEmbroidery) {
      setExpandedAttributeId(invalidEmbroidery.attributeId);
      setSaveError(missingEmbroidery);
      return;
    }
    const missingRequiredSelectionGroups = getMissingRequiredSelectionGroups(
      uiForSave.groups,
      selectedValueIdsForSave,
    );

    if (missingRequiredSelectionGroups.length > 0) {
      const [firstMissingGroup] = missingRequiredSelectionGroups;

      if (!firstMissingGroup) {
        return;
      }

      setExpandedAttributeId(firstMissingGroup.attributeId);
      setLastEditedAttributeId(firstMissingGroup.attributeId);
      window.setTimeout(() => {
        attributeSectionRefs.current
          .get(firstMissingGroup.attributeId)
          ?.scrollIntoView({ behavior: "smooth", block: "center" });
      }, 0);
      setSaveError(
        `Selecciona un valor para "${firstMissingGroup.label}" antes de guardar.`,
      );
      return;
    }
    const missingCustomValues = getMissingCustomValues(
      session,
      uiForSave.groups,
      selectedValueIdsForSave,
      state.customValuesByValueId,
    );

    if (missingCustomValues.length > 0) {
      const [firstMissing] = missingCustomValues;

      if (!firstMissing) {
        return;
      }

      setInvalidCustomValueIds(
        new Set(missingCustomValues.map((item) => item.valueId)),
      );
      setExpandedAttributeId(firstMissing.attributeId);
      setLastEditedAttributeId(firstMissing.attributeId);
      window.setTimeout(() => {
        attributeSectionRefs.current
          .get(firstMissing.attributeId)
          ?.scrollIntoView({ behavior: "smooth", block: "center" });
      }, 0);
      setSaveError(
        missingCustomValues.length === 1
          ? `Falta llenar el texto personalizado de "${firstMissing.attributeLabel}".`
          : `Faltan ${missingCustomValues.length} textos personalizados obligatorios por llenar.`,
      );
      return;
    }

    setInvalidCustomValueIds(new Set());

    if (catalogPreview) {
      if (!visualReleaseId) {
        setSaveError("No se pudo identificar la release que estas probando.");
        return;
      }

      if (!scenarioName.trim()) {
        setSaveError("Escribe un nombre para reconocer este escenario de prueba.");
        return;
      }

      try {
        setIsSaving(true);
        const scenario = await saveVisualReleaseScenario(visualReleaseId, {
          displayName: scenarioName.trim(),
          saleOrderLineId: lineId,
          selectedValueIds: selectedValueIdsForSave,
          customValuesByValueId: state.customValuesByValueId,
        });
        setSaveMessage(
          `Escenario "${scenario.displayName}" guardado solo en el laboratorio. Odoo no fue modificado.`,
        );
      } catch (error) {
        setSaveError(
          error instanceof Error
            ? error.message
            : "No se pudo guardar el escenario de prueba.",
        );
      } finally {
        setIsSaving(false);
      }
      return;
    }

    const previewBlob =
      currentPreview?.renderKey === previewSceneKey ? currentPreview.blob : null;

    if (!previewBlob) {
      setSaveError(
        "La imagen aun se esta actualizando. Espera a que el preview quede en Listo y vuelve a guardar.",
      );
      return;
    }

    try {
      setIsSaving(true);
      const result = await saveDesign(
        lineId,
        previewBlob,
        ui.previewScene,
        selectedValueIdsForSave,
        state.customValuesByValueId,
        ui.logoSelection
          ? ui.logoSelection.placements.flatMap((placement) => {
              const attachment = logoAttachments[placement.valueId];
              return attachment
                ? [{ ...attachment, placementValueId: placement.valueId, placementLabel: placement.label }]
                : [];
            })
          : undefined,
      );
      queryClient.setQueryData<ConfiguratorSession>(
        ["configurator-session", lineId],
        (current) =>
          current
            ? {
                ...current,
                productId: result.productId ?? current.productId,
                selectedValueIds: selectedValueIdsForSave,
                customValuesByValueId: state.customValuesByValueId,
                status: {
                  ...current.status,
                  version: result.version ?? current.status.version,
                  generatedAt: result.generatedAt ?? current.status.generatedAt,
                },
              }
            : current,
      );
      setSaveMessage(
        `Diseno guardado correctamente. Version ${result.version} lista para Odoo.`,
      );
    } catch (error) {
      setSaveError(
        error instanceof Error ? error.message : "No se pudo guardar el diseno.",
      );
    } finally {
      setIsSaving(false);
    }
  }

  async function handleLogout() {
    await logout();
    await queryClient.invalidateQueries({ queryKey: ["auth-session"] });
    navigate(nextUrl, { replace: true });
  }

  return (
    <main
      className={[
        "configurator-page",
        catalogPreview ? "configurator-page--laboratory" : "",
      ]
        .filter(Boolean)
        .join(" ")}
    >
      <header className="app-header">
        <div className="app-header__title">
          <p className="eyebrow">
            {catalogPreview
              ? "Laboratorio visual, sin escritura en Odoo"
              : "Configurador visual externo"}
          </p>
          <h1>{session.productName}</h1>
          <div className="app-header__subline">
            <p className="page-subtitle">
              Orden {session.orderName} · Linea #{session.saleOrderLineId}
            </p>
            <div className="header-chips" aria-label="Resumen rapido">
              <span className="header-chip">V{session.status.version}</span>
              <span className="header-chip">{formatDateTime(session.status.generatedAt)}</span>
            </div>
          </div>
        </div>

        <div className="app-header__meta">
          {authQuery.data.user.isAdmin ? (
            <button
              type="button"
              className="secondary-button secondary-button--compact"
              onClick={() =>
                navigate(
                  catalogPreview
                    ? "/tools/visual-catalog?tab=releases"
                    : "/tools/visual-catalog",
                )
              }
            >
              {catalogPreview ? "Volver a releases" : "Catalogo visual"}
            </button>
          ) : null}
          <div className="meta-pill meta-pill--compact">
            <span>Usuario</span>
            <strong>{authQuery.data.user.name}</strong>
          </div>
          <div className="meta-pill meta-pill--compact">
            <span>Estado Odoo</span>
            <strong>{session.status.orderState}</strong>
          </div>
          <button
            type="button"
            className="secondary-button secondary-button--compact"
            onClick={handleLogout}
          >
            Cerrar sesion
          </button>
        </div>
      </header>

      {catalogPreview ? (
        <section className="visual-laboratory-bar" aria-label="Controles del laboratorio">
          <div className="visual-laboratory-bar__identity">
            <span>Release candidata</span>
            <strong>
              R{session.visualReleaseNumber ?? "?"} · Linea #{lineId}
            </strong>
            {blouseOnlyNeck ? (
              <NeckScopeNotice key={blouseOnlyNeck.id} definition={blouseOnlyNeck} />
            ) : null}
            {(session.visualDefinitions?.length ?? 0) > 0 ? (
              <small>
                Componentes para esta plantilla ({session.productTemplateId}): {(session.visualDefinitions ?? [])
                  .filter((definition) => definition.binding.productTemplateIds.includes(session.productTemplateId))
                  .map(
                    (definition) =>
                      `${definition.displayName} v${definition.version}`,
                  )
                  .join(" · ")}
              </small>
            ) : null}
            <small>Ningun cambio de esta pantalla se envia a Odoo.</small>
          </div>

          <div className="visual-laboratory-modes" role="group" aria-label="Vista de comparacion">
            <button
              type="button"
              className={laboratoryView === "candidate" ? "is-active" : ""}
              onClick={() => setLaboratoryView("candidate")}
            >
              Candidata
            </button>
            <button
              type="button"
              className={laboratoryView === "baseline" ? "is-active" : ""}
              onClick={() => setLaboratoryView("baseline")}
            >
              Base inicial
            </button>
            <button
              type="button"
              className={laboratoryView === "compare" ? "is-active" : ""}
              onClick={() => setLaboratoryView("compare")}
            >
              Comparar
            </button>
          </div>

          <label className="visual-laboratory-scenario-name">
            Nombre del escenario
            <input
              value={scenarioName}
              onChange={(event) => setScenarioName(event.target.value)}
              maxLength={180}
            />
          </label>
        </section>
      ) : null}

      {hasNotices ? (
        <section className="notice-tray" aria-live="polite">
          <div className="notice-tray__summary">
            <span
              className={[
                "notice-tray__badge",
                isReadOnly ? "notice-tray__badge--info" : "notice-tray__badge--warning",
              ]
                .filter(Boolean)
                .join(" ")}
            >
              {isReadOnly
                ? "Solo lectura"
                : `${session.warnings.length} alerta${
                    session.warnings.length > 1 ? "s" : ""
                  }`}
            </span>

            <p className="notice-tray__headline">{noticeHeadline}</p>

            <button
              type="button"
              className="notice-tray__toggle"
              onClick={() => setAreNoticesExpanded((current) => !current)}
            >
              {areNoticesExpanded ? "Ocultar" : "Ver"}
            </button>
          </div>

          {areNoticesExpanded ? (
            <div className="notice-tray__details">
              {isReadOnly ? (
                <p className="info-banner">
                  La linea esta en modo lectura. Puedes revisar el diseno, pero no
                  guardar cambios.
                </p>
              ) : null}

              {session.warnings.map((warning) => (
                <p key={warning} className="warning-banner">
                  {warning}
                </p>
              ))}
            </div>
          ) : null}
        </section>
      ) : null}

      <div className="configurator-layout">
        <aside
          ref={configuratorPanelRef}
          className="configurator-panel"
          aria-label="Panel de configuracion"
        >
          {!catalogPreview && outerwear.family && <ModelPanel key={outerwear.family} view={outerwear} />}
          <div className="configurator-shell" style={outerwear.family && !catalogPreview ? { display: "none" } : undefined}>
            <form className="configurator-form" onSubmit={handleSave}>
              <div className="configurator-form__scroll">
                {ui.groups.map((group, index) => {
                  const previousGroup = ui.groups[index - 1];
                  const showCategory =
                    group.category &&
                    group.category !== previousGroup?.category;

                  return (
                    <div
                      key={group.attributeId}
                      className="attribute-flow-item"
                      ref={(node) => {
                        if (node) {
                          attributeSectionRefs.current.set(group.attributeId, node);
                        } else {
                          attributeSectionRefs.current.delete(group.attributeId);
                        }
                      }}
                    >
                      {showCategory ? (
                        <div className="attribute-category-label">
                          {group.category}
                        </div>
                      ) : null}
                      <AttributeSection
                        group={group}
                        selectedValueIds={state.selectedValueIds[String(group.attributeId)] ?? []}
                        disabledValueIds={disabledValueIds}
                        disabled={isReadOnly}
                        expanded={
                          expandedAttributeId === group.attributeId ||
                          textGroupsWithContent.has(group.attributeId)
                        }
                        isActive={
                          !isLogoUploadActive &&
                          activeAttributeId === group.attributeId
                        }
                        selectionLabel={getSelectionLabel(group.attributeId)}
                        customValuesByValueId={state.customValuesByValueId}
                        onExpandToggle={() =>
                          handleAttributeExpandToggle(group.attributeId)
                        }
                        onSelect={(valueId) =>
                          handleSingleSelect(group.attributeId, valueId)
                        }
                        onToggle={(valueId) =>
                          handleMultiToggle(group.attributeId, valueId)
                        }
                        onCustomValueChange={(valueId, value) => {
                          setLastEditedAttributeId(group.attributeId);
                          handleCustomValueChange(valueId, value);
                        }}
                        invalidCustomValueIds={invalidCustomValueIds}
                      />

                      {ui.logoSelection?.attributeId === group.attributeId ? (
                        <div ref={logoUploadSectionRef}>
                          <LogoUploadSection
                            placements={ui.logoSelection.placements.map((placement) => ({
                              ...placement,
                              attachmentFilename: logoAttachments[placement.valueId]?.filename,
                            }))}
                            error={logoUploadError}
                            accept={LOGO_ATTACHMENT_ACCEPT}
                            disabled={isReadOnly || isSaving}
                            expanded={isLogoUploadExpanded}
                            isActive={isLogoUploadActive}
                            onExpandToggle={() => {
                              setExpandedAttributeId(null);
                              setIsLogoUploadActive(true);
                              setIsLogoUploadExpanded((current) => !current);
                              scheduleLogoUploadScroll();
                            }}
                            onFileChange={handleLogoFileChange}
                            onRemove={(placementValueId) => {
                              pendingLogos.current.delete(placementValueId);
                              setLogoAttachments((current) => {
                                const next = { ...current };
                                delete next[placementValueId];
                                return next;
                              });
                              setLogoUploadError(null);
                              setIsLogoUploadActive(true);
                              setIsLogoUploadExpanded(true);
                            }}
                          />
                        </div>
                      ) : null}
                    </div>
                  );
                })}
              </div>

              <div className="save-panel save-panel--sticky">
                <div className="save-panel__status-row">
                  <div className="save-panel__summary">
                    <strong>
                      {completedSteps}/{totalSteps} listos
                    </strong>
                    <span>{completionPercent}% completo</span>
                  </div>

                  {activeStepLabel ? (
                    <div className="save-panel__current-step" aria-live="polite">
                      <span>Paso actual</span>
                      <strong>
                        {activeStepIndex + 1}/{totalSteps} - {activeStepLabel}
                      </strong>
                      <small>{activeStepSelection}</small>
                    </div>
                  ) : null}

                  <span className="save-panel__version">V{session.status.version}</span>
                </div>

                <div
                  className="save-panel__progress-track"
                  role="progressbar"
                  aria-label="Progreso de configuracion"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={completionPercent}
                >
                  <span style={{ width: `${completionPercent}%` }} />
                </div>

                <button
                  type="submit"
                  className="primary-button"
                  disabled={
                    isSaving ||
                    isReadOnly
                  }
                >
                  {isSaving
                    ? "Guardando..."
                    : isReadOnly
                      ? "Solo lectura"
                      : catalogPreview
                        ? "Guardar escenario de prueba"
                        : "Guardar diseno"}
                </button>

                {saveMessage ? (
                  <p className="success-banner" role="status">
                    {saveMessage}
                  </p>
                ) : null}

                {saveError ? (
                  <p className="error-banner" role="alert">
                    {saveError}
                  </p>
                ) : null}
              </div>
            </form>
          </div>
        </aside>

        <section
          className={[
            "preview-panel",
            catalogPreview ? "preview-panel--laboratory" : "",
            catalogPreview && laboratoryView === "compare"
              ? "preview-panel--comparison"
              : "",
          ]
            .filter(Boolean)
            .join(" ")}
          aria-label="Panel de previsualizacion"
        >
          {catalogPreview && laboratoryView === "compare" && baselineUiModel ? (
            <div className="visual-laboratory-comparison">
              <figure>
                <figcaption>Candidata R{session.visualReleaseNumber ?? "?"}</figcaption>
                <DesignPreviewCanvas
                  showBlouseTab={[8, 1352, 1353, 1354, 1355, 1356].includes(session.productTemplateId)}
                  scene={ui.previewScene}
                  renderKey={previewSceneKey}
                  readOnly={false}
                  onBlobReady={handleBlobReady}
                />
              </figure>
              <figure>
                <figcaption>Base al crear la candidata</figcaption>
                <DesignPreviewCanvas
                  showBlouseTab={[8, 1352, 1353, 1354, 1355, 1356].includes(session.productTemplateId)}
                  scene={baselineUiModel.previewScene}
                  renderKey={baselinePreviewSceneKey}
                  readOnly
                  onBlobReady={() => undefined}
                />
              </figure>
            </div>
          ) : catalogPreview && laboratoryView === "baseline" && baselineUiModel ? (
            <DesignPreviewCanvas
              showBlouseTab={[8, 1352, 1353, 1354, 1355, 1356].includes(session.productTemplateId)}
              scene={baselineUiModel.previewScene}
              renderKey={baselinePreviewSceneKey}
              readOnly
              onBlobReady={() => undefined}
            />
          ) : (
            <DesignPreviewCanvas
              showBlouseTab={[8, 1352, 1353, 1354, 1355, 1356].includes(session.productTemplateId)}
              scene={ui.previewScene}
              renderKey={previewSceneKey}
              readOnly={isReadOnly}
              {...(!catalogPreview && { outerwear })}
              onBlobReady={handleBlobReady}
            />
          )}
        </section>
      </div>
    </main>
  );
}
