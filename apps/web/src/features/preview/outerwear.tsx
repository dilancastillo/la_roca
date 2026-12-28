import { useState } from "react";

const drawings = import.meta.glob<string>("../../modelos/*.svg", { eager: true, query: "?url", import: "default" });
function model(key: string, name: string) {
  const file = (side: string) => {
    const entry = Object.entries(drawings).find(([path]) =>
      path.split("/").pop()?.toLowerCase() === key + "-" + side + ".svg");
    if (!entry) throw new Error("Falta la vista " + side + " de " + name);
    return entry[1];
  };
  return { name, Frente: file("frente"), Espalda: file("espalda") };
}

export const models = {
  Bata: [
    model("bata-pinzas-mujer", "Pinzas · Mujer"),
    model("bata-princesa-mujer", "Princesa · Mujer"),
    model("bata-rectangular-hombre", "Rectangular · Hombre"),
    model("bata-curva-hombre", "Curva · Hombre"),
  ],
  Chaqueta: [
    model("1336-medicina", "Medicina"),
    model("1337-enfermeria-basica", "Enfermería Básica"),
    model("1338-enfermeria-practicas", "Enfermería Prácticas"),
    model("1339-fisioterapia-basica", "Fisioterapia Básica"),
    model("1340-fisioterapia-practicas", "Fisioterapia Prácticas"),
    model("1341-invierno-los-angeles", "Invierno Los Ángeles"),
  ],
};
export type Family = keyof typeof models;
export function useOuterwear(lineId: number) {
  const initial = { lineId, family: null as Family | null, Bata: 0, Chaqueta: 0 };
  const [state, set] = useState(initial);
  const current = state.lineId === lineId ? state : initial;
  const { family } = current;
  return {
    family,
    select: (value: Family | null) => set({ ...current, family: value }),
    model: family ? models[family][current[family]] : null,
    choose: (index: number) => family && set({ ...current, [family]: index }),
  };
}
export type Outerwear = ReturnType<typeof useOuterwear>;

export function ModelPanel({ view }: { view: Outerwear }) {
  const { family, model } = view;
  const [expanded, toggle] = useState(true);
  if (!family || !model) return null;
  return <div className="configurator-form__scroll garment-list">
    <div className="attribute-category-label">{family}</div>
    <section className={"config-section config-section--active" + (expanded ? " config-section--expanded" : "")}>
      <div className="config-section__header">
        <button type="button" className="config-section__header-button" aria-expanded={expanded} onClick={() => toggle(!expanded)}>
          <span className="config-section__header-main">
            <span className="config-section__title-row"><span className="config-section__legend">Modelo de {family.toLowerCase()}</span></span>
            <span className="config-section__selection">{model.name}</span>
          </span><span aria-hidden>{expanded ? "⌃" : "⌄"}</span>
        </button>
      </div>
      {expanded && <div className="config-section__body">
        <div className="image-option-grid">
          {models[family].map((item, index) => <button type="button" key={item.name}
            className={"image-option-card" + (item === model ? " image-option-card--selected" : "")}
            aria-pressed={item === model} onClick={() => view.choose(index)}>
            <img src={item.Frente} alt="" /><span>{item.name}</span>
          </button>)}
        </div>
      </div>}
    </section>
    <p className="config-section__help">Solo vista previa. La selección no modifica el uniforme ni se guarda en Odoo.</p>
  </div>;
}
