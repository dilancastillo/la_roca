/// <reference types="vite/client" />
const drawings = import.meta.glob<string>("../../modelos/*.svg", { eager: true, query: "?url", import: "default" });
function model(key: string, name: string) {
  const file = (side: string) => {
    const entry = Object.entries(drawings).find(([path]) =>
      path.split("/").pop()?.toLowerCase() === key + "-" + side + ".svg");
    if (!entry) throw new Error("Falta la vista " + side + " de " + name);
    return entry[1];
  };
  return { key, name, Frente: file("frente"), Espalda: file("espalda") };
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

const fabric = import.meta.glob<string>("../../modelos/tela/*.png", { eager: true, query: "?url", import: "default" });

export function jacketForTemplate(templateId: number) {
  const jacket = models.Chaqueta.find(item => item.key.startsWith(templateId + "-"));
  if (!jacket) return undefined;
  const mask = (side: string) => {
    const entry = Object.entries(fabric).find(([path]) =>
      path.split("/").pop()?.toLowerCase() === jacket.key + "-" + side + ".png");
    if (!entry) throw new Error("Falta la máscara de " + jacket.name);
    return entry[1];
  };
  return {
    Frente: { src: jacket.Frente, mask: mask("frente") },
    Espalda: { src: jacket.Espalda, mask: mask("espalda") },
  };
}
