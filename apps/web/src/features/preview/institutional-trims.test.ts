import { expect, it } from "vitest";
import { institutionalTrimAllowed } from "../configurator/lib/derive-configurator-ui";

it.each([1352, 1362])("separa el vivo de JDC y Presillas en %i", id => {
  expect(institutionalTrimAllowed(id, "JDC", "Cuello")).toBe(false);
  expect(institutionalTrimAllowed(id, "JDC", "Cuello V lineal externo izquierdo")).toBe(true);
  expect(institutionalTrimAllowed(id, "PRESILLAS", "Cuello V lineal externo izquierdo")).toBe(false);
  expect(institutionalTrimAllowed(id, "PRESILLAS", "Bolsillos inferiores parte superior izquierda")).toBe(true);
});
it.each([1356,1370])("conserva el vivo sin pespunte en %i", id => {
  expect(institutionalTrimAllowed(id, "CUELLO V", "Pespunte bolsillo")).toBe(false);
  expect(institutionalTrimAllowed(id, "CUELLO V", "Bolsillos inferiores completa izquierda")).toBe(true);
});
