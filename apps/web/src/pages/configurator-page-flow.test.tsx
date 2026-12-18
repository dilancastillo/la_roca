// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ConfiguratorSession } from "@repo/shared/schemas/configurator";
import { ConfiguratorPage } from "./configurator-page";
import { deriveConfiguratorUi } from "../features/configurator/lib/derive-configurator-ui";
import { getBlouseOnlyNeck } from "../features/visual-catalog/neck-scope-notice";
import * as visualApi from "../features/visual-catalog/api";

const mocks = vi.hoisted(() => ({ session: undefined as ConfiguratorSession | undefined, save: vi.fn(), admin: false }));
vi.mock("../features/auth/hooks/use-auth-session", () => ({ useAuthSession: () => ({ data: { user: { name: "Asesor", isAdmin: mocks.admin } }, isLoading: false, isError: false }) }));
vi.mock("../features/configurator/hooks/use-configurator-session", () => ({ useConfiguratorSession: () => ({ data: mocks.session, isLoading: false, isFetching: false, isError: false }) }));
// Never emits a PNG: validation must guide the user even while rendering is
// pending, while a complete valid form must still refuse a stale/missing PNG.
vi.mock("../features/preview/components/design-preview-canvas", () => ({ DesignPreviewCanvas: () => <div>Vista previa pendiente</div> }));
vi.mock("../features/save-design/save-design", () => ({ saveDesign: mocks.save }));

function attribute(id: number, name: string, names: string[]) {
  return { id, name, displayType: "radio" as const, selectionMode: "single" as const, variantMode: "no_variant" as const,
    values: names.map((valueName, index) => ({ id: id * 100 + index, sourceValueId: id * 100 + index, name: valueName, attributeId: id, attributeName: name,
      allowsCustomValue: (id === 161 || id === 162) && valueName !== "Original" })) };
}

function freshUniform(): ConfiguratorSession {
  return {
    saleOrderLineId: 1, saleOrderId: 1, orderName: "S00001", productId: 1, productTemplateId: 7, productName: "Uniforme", graphicManifestKey: "uniforme",
    attributes: [attribute(142, "Género", ["Mujer"]), attribute(141, "Material", ["Antifluido"]), attribute(798, "Color", ["Azul prueba"]), attribute(143, "Talla de blusa", ["Ninguno", "M sin tallar"]), attribute(163, "Talla pantalón", ["Ninguno", "8"]), attribute(145, "Modelo de cuello", ["Ninguno", "CUELLO V"]), attribute(154, "Modelo bolsillo inferior", ["Sin selección", "Ninguno", "RECTANGULAR"]), attribute(160, "Tipo bota", ["Personalizado", "Original"]), attribute(161, "Largo bota", ["Original", "Largo"]), attribute(162, "Ancho bota", ["Original", "Ancho"])],
    selectedValueIds: {}, customValuesByValueId: {}, exclusions: [], visualDefinitions: [], warnings: [], existingDesignBase64: null,
    status: { canEdit: true, isLocked: false, orderState: "draft", version: 0, generatedAt: null },
  };
}

function openPage() {
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter initialEntries={["/line/1"]}><Routes><Route path="/line/:saleOrderLineId" element={<ConfiguratorPage />} /></Routes></MemoryRouter></QueryClientProvider>);
}

describe("flujo real de guardar una línea nueva", () => {
  beforeEach(() => {
    mocks.session = freshUniform(); mocks.save.mockReset(); mocks.admin = false;
    Element.prototype.scrollIntoView = vi.fn();
    window.requestAnimationFrame = (callback) => window.setTimeout(() => callback(0), 0);
    window.cancelAnimationFrame = window.clearTimeout;
  });
  afterEach(cleanup);

  it("R378 avisa cuando el cuello es solo de Blusa y la nueva candidata usa el vector en Uniforme", async () => {
    const session = mocks.session!;
    mocks.admin = true;
    session.saleOrderLineId = 133;
    session.visualReleaseNumber = 378;
    const neck = session.attributes.find(a => a.id === 145)!.values[1]!;
    Object.assign(neck, { id: 1163, sourceValueId: 561, name: "ENFERMERA UB" });
    session.selectedValueIds = { "145": [1163], "142": [14200] };
    const def = {
      id: "cuello-ub-v3", seriesId: "cuello-ub", version: 3, displayName: neck.name,
      slot: "neck" as const, layer: "component" as const,
      binding: { productTemplateIds: [5], attributeId: 145, attributeName: "Modelo de cuello", valueId: 341, sourceValueId: 561, valueName: neck.name },
      activationConditions: [{ attributeId: 142, attributeName: "Género", sourceValueIds: [14200], valueNames: ["Mujer"] }],
      selectedElementIds: ["cuello"], elementPaints: {},
      runtimeSvg: '<svg xmlns="http://www.w3.org/2000/svg"><path id="cuello" d="M350 150 L540 540 L730 150"/></svg>',
    };
    session.visualDefinitions = [def];
    const scene = () => deriveConfiguratorUi(session, session.selectedValueIds).previewScene.uniformParts!.blouse;
    expect(scene().neckImageSrc).toContain("blouse-model-43.svg");
    expect(getBlouseOnlyNeck(session, { "145": [1163], "142": [] })).toBeUndefined();
    const extended = { ...def, binding: { ...def.binding, productTemplateIds: [5, 7] } };
    const clone = vi.spyOn(visualApi, "cloneVisualDefinition").mockResolvedValue(
      { ...extended, status: "draft" } as Awaited<ReturnType<typeof visualApi.cloneVisualDefinition>>,
    );
    try {
      render(<QueryClientProvider client={new QueryClient()}>
        <MemoryRouter initialEntries={["/lab/378/133"]}>
          <Routes><Route path="/lab/:visualReleaseId/:saleOrderLineId" element={<ConfiguratorPage catalogPreview />} /></Routes>
        </MemoryRouter>
      </QueryClientProvider>);
      expect(await screen.findByText(/ENFERMERA UB v3 solo aplica a Blusa/)).toBeTruthy();
      expect(clone).not.toHaveBeenCalled();
      fireEvent.click(screen.getByRole("button", { name: "Crear borrador para Blusa y Uniforme" }));
      expect(await screen.findByRole("link", { name: "Revisar en Versiones" })).toBeTruthy();
      expect(clone).toHaveBeenCalledWith(def.id, true);
      expect(mocks.save).not.toHaveBeenCalled();
      expect(scene().neckImageSrc).toContain("blouse-model-43.svg");
      session.visualDefinitions = [extended];
      expect(getBlouseOnlyNeck(session, session.selectedValueIds)).toBeUndefined();
      expect(scene().neckImageSrc).toBeUndefined();
      expect(scene().hasDynamicNeckVisual).toBe(true);
      expect(decodeURIComponent(scene().garmentDetailImageSrcs?.join("") ?? "")).toContain("M350 150 L540 540 L730 150");
    } finally {
      clone.mockRestore();
    }
  });

  it("avisa si Uniforme aún dibuja un cuello anterior y solo Blusa recibe la corrección", async () => {
    const session = mocks.session!;
    mocks.admin = true;
    const neck = session.attributes.find(a => a.id === 145)!.values[1]!;
    Object.assign(neck, { id: 1163, sourceValueId: 561, name: "ENFERMERA UB" });
    session.selectedValueIds = { "145": [1163], "142": [14200] };
    const change = {
      id: "blusa-v12", displayName: neck.name, version: 12,
      binding: { productTemplateIds: [5], attributeId: 145, attributeName: "Modelo de cuello", valueId: 341, sourceValueId: 561, valueName: neck.name },
      activationConditions: [{ attributeId: 142, attributeName: "Género", sourceValueIds: [14200], valueNames: ["Mujer"] }],
    };
    const previous = {
      ...change, id: "compartido-v11", seriesId: "cuello", version: 11,
      slot: "neck" as const, layer: "component" as const,
      binding: { ...change.binding, productTemplateIds: [5, 7] },
      selectedElementIds: ["cuello"], elementPaints: {},
      runtimeSvg: '<svg xmlns="http://www.w3.org/2000/svg"><path id="cuello" d="M350 150 L540 511 L730 150"/></svg>',
    };
    session.visualDefinitions = [previous];
    const notice = () => getBlouseOnlyNeck(session, session.selectedValueIds);
    expect(notice()).toBeUndefined();
    session.laboratoryNeckChanges = [];
    expect(notice()).toBeUndefined();
    session.laboratoryNeckChanges = [{ ...change, binding: { ...change.binding, sourceValueId: 562 } }];
    expect(notice()).toBeUndefined();
    session.laboratoryNeckChanges = [change, previous];
    expect(notice()).toBeUndefined();
    session.laboratoryNeckChanges = [change];
    expect(getBlouseOnlyNeck(session, { "145": [1163], "142": [] })).toBeUndefined();
    expect(notice()).toMatchObject({ id: change.id, shown: "ENFERMERA UB v11" });
    render(<QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={["/lab/378/133"]}>
        <Routes><Route path="/lab/:visualReleaseId/:saleOrderLineId" element={<ConfiguratorPage catalogPreview />} /></Routes>
      </MemoryRouter>
    </QueryClientProvider>);
    expect(await screen.findByText(/ENFERMERA UB v12 solo aplica a Blusa/)).toBeTruthy();
    expect(screen.getByText(/se muestra ENFERMERA UB v11/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Base inicial" }));
    expect(screen.queryByText(/ENFERMERA UB v12 solo aplica/)).toBeNull();
    expect(session.visualDefinitions).toEqual([previous]);
    expect(mocks.save).not.toHaveBeenCalled();
  });

  it("al guardar vacío solicita color y después talla de blusa, sin autocompletarlas", async () => {
    openPage();
    fireEvent.click(await screen.findByRole("button", { name: "Guardar diseno" }));
    expect(await screen.findByText('Selecciona un valor para "Color" antes de guardar.')).toBeTruthy();
    fireEvent.click(await screen.findByRole("button", { name: "Azul prueba" }));
    fireEvent.click(await screen.findByRole("button", { name: "Guardar diseno" }));
    expect(await screen.findByText('Selecciona un valor para "Talla de blusa" antes de guardar.')).toBeTruthy();
    fireEvent.click(await screen.findByRole("button", { name: "M sin tallar" }));
    fireEvent.click(await screen.findByRole("button", { name: "Guardar diseno" }));
    expect(await screen.findByText('Selecciona un valor para "Talla pantalón" antes de guardar.')).toBeTruthy();
    fireEvent.click(await screen.findByRole("button", { name: "8" }));
    fireEvent.click(await screen.findByRole("button", { name: "Guardar diseno" }));
    expect(await screen.findByText('Selecciona un valor para "Modelo de cuello" antes de guardar.')).toBeTruthy();
    fireEvent.click(await screen.findByRole("button", { name: /^Ninguno/ }));
    fireEvent.click(await screen.findByRole("button", { name: "Guardar diseno" }));
    expect(await screen.findByText('Selecciona un valor para "Modelo de cuello" antes de guardar.')).toBeTruthy();
    fireEvent.click(await screen.findByRole("button", { name: /CUELLO V/ }));
    fireEvent.click(await screen.findByRole("button", { name: "Guardar diseno" }));
    expect(await screen.findByText('Selecciona un valor para "Modelo bolsillo inferior" antes de guardar.')).toBeTruthy();
    fireEvent.click(await screen.findByRole("button", { name: /^Ninguno/ }));
    fireEvent.click(await screen.findByRole("button", { name: "Guardar diseno" }));
    expect(await screen.findByRole("button", { name: /Tipo bota.*Personalizado/ })).toBeTruthy();
    expect(await screen.findByText("Faltan 2 textos personalizados obligatorios por llenar.")).toBeTruthy();
    expect(mocks.save).not.toHaveBeenCalled();
  }, 15000);

  it("conserva valores guardados y exige las medidas personalizadas sin inventar números", async () => {
    const session = mocks.session!;
    session.selectedValueIds = { "142": [14200], "141": [14100], "798": [79800], "143": [14301], "163": [16301], "145": [14501], "154": [15401], "160": [16000] };
    openPage();
    fireEvent.click(await screen.findByRole("button", { name: "Guardar diseno" }));
    expect(await screen.findByText("Faltan 2 textos personalizados obligatorios por llenar.")).toBeTruthy();
    const length = await screen.findByRole("textbox", { name: /Valor personalizado para Largo/ });
    expect((length as HTMLInputElement).value).toBe("");
    fireEvent.change(length, { target: { value: "100" } });
    fireEvent.click(await screen.findByRole("button", { name: "Guardar diseno" }));
    expect(await screen.findByText('Falta llenar el texto personalizado de "Ancho bota".')).toBeTruthy();
    expect((await screen.findByRole("textbox", { name: /Valor personalizado para Ancho/ }) as HTMLInputElement).value).toBe("");
    expect(mocks.save).not.toHaveBeenCalled();
  });

  it("pide tallas antes del cuello con los Ninguno iniciales de una variante nueva", async () => {
    const session = mocks.session!;
    const noneIds = { "798": 3205, "143": 3121, "163": 3324, "145": 3171 };
    for (const [attributeId, noneId] of Object.entries(noneIds)) {
      const field = session.attributes.find((a) => a.id === Number(attributeId))!;
      if (attributeId === "798") field.values.unshift({ id: noneId, sourceValueId: noneId, name: "Ninguno", attributeId: Number(attributeId), attributeName: field.name });
      else field.values[0]!.id = noneId;
      session.selectedValueIds[attributeId] = [noneId];
    }
    session.exclusions.push({ sourceValueId: 14301, excludedValueId: 3171 });
    openPage();
    fireEvent.click(await screen.findByRole("button", { name: "Guardar diseno" }));
    expect(await screen.findByText('Selecciona un valor para "Color" antes de guardar.')).toBeTruthy();
    fireEvent.click(await screen.findByRole("button", { name: "Azul prueba" }));
    fireEvent.click(screen.getByRole("button", { name: "Guardar diseno" }));
    expect(await screen.findByText('Selecciona un valor para "Talla de blusa" antes de guardar.')).toBeTruthy();
    fireEvent.click(await screen.findByRole("button", { name: "M sin tallar" }));
    fireEvent.click(screen.getByRole("button", { name: "Guardar diseno" }));
    expect(await screen.findByText('Selecciona un valor para "Talla pantalón" antes de guardar.')).toBeTruthy();
    fireEvent.click(await screen.findByRole("button", { name: "8" }));
    fireEvent.click(screen.getByRole("button", { name: "Guardar diseno" }));
    expect(await screen.findByText('Selecciona un valor para "Modelo de cuello" antes de guardar.')).toBeTruthy();
    expect(mocks.save).not.toHaveBeenCalled();
  }, 15000);

  it("con datos completos no guarda hasta disponer del PNG actual", async () => {
    mocks.session!.selectedValueIds = { "142": [14200], "141": [14100], "798": [79800], "143": [14301], "163": [16301], "145": [14501], "154": [15401], "160": [16001] };
    openPage();
    fireEvent.click(await screen.findByRole("button", { name: "Guardar diseno" }));
    expect(await screen.findByText("La imagen aun se esta actualizando. Espera a que el preview quede en Listo y vuelve a guardar.")).toBeTruthy();
    expect(mocks.save).not.toHaveBeenCalled();
  });

  it("permite elegir talla y bolsillo real antes de resolver el detalle dependiente Sin bolsillos", async () => {
    const session = mocks.session!;
    const pocket = session.attributes.find((a) => a.id === 154)!;
    pocket.values = [
      { id: 3312, sourceValueId: 3312, name: "Sin selección", attributeId: 154, attributeName: pocket.name },
      { id: 1214, sourceValueId: 1214, name: "Ninguno", attributeId: 154, attributeName: pocket.name },
      { id: 1202, sourceValueId: 594, name: "RECTANGULAR", attributeId: 154, attributeName: pocket.name },
    ];
    session.attributes.splice(session.attributes.indexOf(pocket) + 1, 0, {
      ...attribute(815, "¿Bolsillos inferiores con cremallera?", ["No", "Si"]),
    }, { ...attribute(155, "Opciones de cremallera", ["Sin bolsillos", "Cremallera central"]),
      values: [
        { id: 1224, sourceValueId: 1224, name: "Sin bolsillos", attributeId: 155, attributeName: "Opciones de cremallera" },
        { id: 1225, sourceValueId: 1225, name: "Cremallera central", attributeId: 155, attributeName: "Opciones de cremallera" },
      ],
    });
    session.selectedValueIds = { "142": [14200], "141": [14100], "798": [79800], "143": [14300], "163": [16301], "145": [14500], "155": [1224], "815": [81500] };
    session.exclusions = [
      { sourceValueId: 1224, excludedValueId: 1202 },
      { sourceValueId: 14500, excludedValueId: 14301 },
      { sourceValueId: 14301, excludedValueId: 14500 },
    ];
    openPage();
    fireEvent.click(await screen.findByRole("button", { name: "Guardar diseno" }));
    expect(await screen.findByText('Selecciona un valor para "Talla de blusa" antes de guardar.')).toBeTruthy();
    const blouseSize = await screen.findByRole("button", { name: "M sin tallar" });
    expect(blouseSize.hasAttribute("disabled")).toBe(false);
    fireEvent.click(blouseSize);
    fireEvent.click(screen.getByRole("button", { name: "Guardar diseno" }));
    expect(await screen.findByText('Selecciona un valor para "Modelo de cuello" antes de guardar.')).toBeTruthy();
    fireEvent.click(await screen.findByRole("button", { name: /CUELLO V/ }));
    fireEvent.click(screen.getByRole("button", { name: "Guardar diseno" }));
    expect(await screen.findByText('Selecciona un valor para "Modelo bolsillo inferior" antes de guardar.')).toBeTruthy();
    const realPocket = await screen.findByRole("button", { name: /RECTANGULAR/ });
    expect(realPocket.hasAttribute("disabled")).toBe(false);
    fireEvent.click(realPocket);
    fireEvent.click(screen.getByRole("button", { name: "Guardar diseno" }));
    expect(await screen.findByText("Faltan 2 textos personalizados obligatorios por llenar.")).toBeTruthy();
    expect(mocks.save).not.toHaveBeenCalled();
  }, 15000);
});
