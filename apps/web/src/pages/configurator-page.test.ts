import { describe, expect, it } from "vitest";
import {
  selectUniformNeck,
  uniformPanelGroups,
  getTextGroupsWithContent,
  getMissingRequiredSelectionGroups,
} from "./configurator-page";

describe("validación antes de guardar", () => {
  it("solicita color, tallas y modelos antes de las medidas sin inventar selecciones", () => {
    const groups = ["Color", "Talla de blusa", "Talla pantalón", "Modelo de cuello", "Modelo bolsillo inferior", "Tipo bota", "Largo bota", "Ancho bota"]
      .map((label, index) => ({
        attributeId: index + 1, label, controlType: "chips" as const, selectionMode: "single" as const,
        options: [{ id: 100 + index, name: "Elegido" }],
      }));
    const selected: Record<string, number[]> = {};
    for (const group of groups) {
      expect(getMissingRequiredSelectionGroups(groups, selected)[0]?.label).toBe(group.label);
      selected[String(group.attributeId)] = [group.options[0]!.id];
    }
    expect(getMissingRequiredSelectionGroups(groups, selected)).toEqual([]);
  });

  it("no considera completado un grupo con un ID que ya no existe en sus opciones", () => {
    const group = { attributeId: 1, label: "Talla de blusa", controlType: "chips" as const, selectionMode: "single" as const, options: [{ id: 10, name: "M" }] };
    expect(getMissingRequiredSelectionGroups([group], { "1": [999] })).toEqual([group]);
  });

  const neckGroup = {
    attributeId: 63,
    label: "Modelo de cuello",
    controlType: "image" as const,
    selectionMode: "single" as const,
    options: [
      { id: 1, name: "Ninguno" },
      { id: 2, name: "CUELLO V" },
    ],
  };

  it("mantiene pendiente el modelo de cuello cuando está en Ninguno", () => {
    expect(
      getMissingRequiredSelectionGroups([neckGroup], { "63": [1] }),
    ).toEqual([neckGroup]);
  });

  it("permite guardar cuando se selecciona un cuello real", () => {
    expect(
      getMissingRequiredSelectionGroups([neckGroup], { "63": [2] }),
    ).toEqual([]);
  });

  it("bloquea Sin selección y permite una selección explícita en el bolsillo inferior", () => {
    const lowerPocketGroup = {
      attributeId: 70,
      label: "Modelo bolsillo inferior",
      controlType: "image" as const,
      selectionMode: "single" as const,
      options: [
        { id: 1, name: "Sin selección" },
        { id: 2, name: "Ninguno" },
        { id: 3, name: "COSTURA" },
      ],
    };

    expect(
      getMissingRequiredSelectionGroups([lowerPocketGroup], { "70": [1] }),
    ).toEqual([lowerPocketGroup]);
    expect(
      getMissingRequiredSelectionGroups([lowerPocketGroup], { "70": [2] }),
    ).toEqual([]);
  });

  it("bloquea Ninguno en color y tallas, pero conserva Sin selección como variante válida", () => {
    const colorGroup = {
      attributeId: 71,
      label: "Color",
      controlType: "chips" as const,
      selectionMode: "single" as const,
      options: [
        { id: 1, name: "Ninguno" },
        { id: 2, name: "Azul" },
      ],
    };
    const pantsSizeGroup = {
      attributeId: 72,
      label: "Talla pantalón",
      controlType: "chips" as const,
      selectionMode: "single" as const,
      options: [
        { id: 3, name: "Ninguno" },
        { id: 4, name: "Sin selección" },
        { id: 5, name: "6" },
      ],
    };

    expect(
      getMissingRequiredSelectionGroups(
        [colorGroup, pantsSizeGroup],
        { "71": [1], "72": [3] },
      ),
    ).toEqual([colorGroup, pantsSizeGroup]);
    expect(
      getMissingRequiredSelectionGroups(
        [colorGroup, pantsSizeGroup],
        { "71": [2], "72": [4] },
      ),
    ).toEqual([]);
  });
});

describe("expansión condicional de campos de texto", () => {
  const textGroup = {
    attributeId: 150,
    label: "¿Texto en manga derecha?",
    controlType: "chips" as const,
    selectionMode: "single" as const,
    options: [
      { id: 10, name: "No", allowsCustomValue: false },
      { id: 11, name: "Si", allowsCustomValue: true },
    ],
  };

  it("abre automáticamente el texto seleccionado que contiene información", () => {
    expect(
      getTextGroupsWithContent(
        [textGroup],
        { "150": [11] },
        { "11": "LA ROCA" },
      ),
    ).toEqual(new Set([150]));
  });

  it("no abre un texto vacío ni una medida", () => {
    const measurementGroup = {
      attributeId: 151,
      label: "Largo bota",
      controlType: "chips" as const,
      selectionMode: "single" as const,
      options: [{ id: 12, name: "Largo", allowsCustomValue: true }],
    };

    expect(
      getTextGroupsWithContent(
        [measurementGroup, textGroup],
        { "151": [12], "150": [11] },
        {},
      ),
    ).toEqual(new Set());
  });

  it("abre tallas y pespunte únicamente cuando tienen texto", () => {
    const sizeGroup = {
      attributeId: 152,
      label: "Talla de blusa",
      controlType: "chips" as const,
      selectionMode: "single" as const,
      options: [{ id: 13, name: "Personalizada", allowsCustomValue: true }],
    };
    const stitchingGroup = {
      attributeId: 153,
      label: "Pespunte",
      controlType: "chips" as const,
      selectionMode: "single" as const,
      options: [{ id: 14, name: "Personalizado", allowsCustomValue: true }],
    };

    expect(
      getTextGroupsWithContent(
        [sizeGroup, stitchingGroup],
        { "152": [13], "153": [14] },
        { "13": "M", "14": "Doble hilo" },
      ),
    ).toEqual(new Set([152, 153]));
  });

  it("se contrae al borrar el último contenido", () => {
    expect(
      getTextGroupsWithContent([textGroup], { "150": [11] }, { "11": "" }),
    ).toEqual(new Set());
  });
});

it("limita los uniformes institucionales a cinco campos en orden sin reintroducir pinzas ocultas", () => {
  const groups = [146, 819, 163, 141, 144, 142, 143, 798].map(attributeId => ({
    attributeId, label: String(attributeId), options: [],
    controlType: "chips" as const, selectionMode: "single" as const,
  }));
  const medicine = { graphicManifestKey: "uniforme", productTemplateId: 8 };
  const nursing = { graphicManifestKey: "UNIFORME", productTemplateId: 1352 };
  expect(uniformPanelGroups(medicine, groups).map(g => g.attributeId)).toEqual([142, 143, 163, 144, 819]);
  expect(uniformPanelGroups(nursing, groups).map(g => g.attributeId)).toEqual([142, 143, 163, 144, 819]);
  expect(uniformPanelGroups({ graphicManifestKey: "blusa", productTemplateId: 5 }, groups)).toEqual(groups);
  expect(uniformPanelGroups(nursing, groups.filter(g => g.attributeId !== 144))).toHaveLength(4);
  expect(groups).toHaveLength(8);
});

it.each([8, 1352])("muestra solo los bordados habilitados al elegir Sí en la plantilla %i", productTemplateId => {
  const session = { graphicManifestKey: "uniforme", productTemplateId };
  const groups = [819, 146, 816, 817, 142].map(attributeId => ({
    attributeId, label: String(attributeId),
    options: [{ id: 1, name: "No" }, { id: 2, name: "Sí" }],
    controlType: "chips" as const, selectionMode: "single" as const,
  }));
  const visible = (id: number) => uniformPanelGroups(session, groups, { "819": [id], "816": [2] })
    .map(group => group.attributeId);
  expect(visible(1)).toEqual([142, 819]);
  expect(visible(2)).toEqual([142, 819, 816, 817]);
  const missing = uniformPanelGroups(session, groups.slice(0, 2), { "819": [2] });
  expect(missing[0]?.helpText).toContain("No hay ubicaciones");
  expect(visible(1)).toEqual([142, 819]);
});

it("Medicina Prácticas muestra solo las decisiones de la prenda vendida", () => {
  const groups = [142,143,163,144,819,141,145,157,146].map(attributeId => ({
    attributeId, label: String(attributeId), options: [],
    controlType: "chips" as const, selectionMode: "single" as const,
  }));
  const visible = (productTemplateId: number, graphicManifestKey: string) =>
    uniformPanelGroups({ productTemplateId, graphicManifestKey }, groups).map(g => g.attributeId);
  for (let id = 1360; id <= 1370; id += 2) {
    expect(visible(id, "blusa-antifluido-t180")).toEqual([142,143,144,819]);
    expect(visible(id + 1, "pantalon")).toEqual([142,163]);
  }
  expect(visible(8, "uniforme")).toEqual([142,143,163,144,819]);
  expect(visible(5, "blusa-antifluido-t180")).toHaveLength(groups.length);
  expect(visible(1361, "otra")).toHaveLength(groups.length);
});

it.each([1352, 1362, 1356, 1370])("sincroniza cuello y conserva tallas en %i", productTemplateId => {
  const nursing = productTemplateId === 1352 || productTemplateId === 1362;
  const attributes = [
    { id: 142, name: "Genero", values: [{id: 1, name: "Hombre"}, {id: 2, name: "Mujer"}] },
    { id: 145, name: "Modelo de cuello", values: [
      {id: 3, name: nursing ? "PRESILLAS" : "FISIOPRACTICAS"},
      {id: 4, name: nursing ? "JDC" : "CUELLO V"},
    ] },
  ] as Parameters<typeof selectUniformNeck>[0]["attributes"];
  const sizes = {143: [55], 163: [88]};
  const male = selectUniformNeck({productTemplateId, attributes}, {...sizes, 142: [1], 145: [3]});
  expect(male).toEqual({...sizes, 142: [1], 145: [4]});
  expect(selectUniformNeck({productTemplateId, attributes}, {...male, 142: [2]}))
    .toEqual({...sizes, 142: [2], 145: [3]});
});
