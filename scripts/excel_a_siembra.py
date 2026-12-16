#!/usr/bin/env python3
"""Convierte el plano de siembra (Excel) en datos/siembra.js para Conteo Statice.

Uso:
    python scripts/excel_a_siembra.py "PLANO DE SIEMBRA.xlsx" --hoja "Statice"
    python scripts/excel_a_siembra.py plano.xlsx --hoja Hoja1 --bloques 5 6 7

Columnas requeridas (en cualquier fila de encabezado, sin importar mayúsculas ni tildes):
    Bloque, Nave, Lado, Cama, Variedad, Total plantas, Piloto (VERDADERO/FALSO)
Opcional: Piloto/homogenea ("1", "1P"...). Si existe, define el grupo de camas que
representa cada cama piloto, y la "P" también la marca como piloto.
Requiere: pip install openpyxl
"""
import argparse
import datetime as dt
import json
import os
import sys
import unicodedata

try:
    import openpyxl
except ImportError:
    sys.exit("Falta openpyxl. Instálelo con:  pip install openpyxl")


def norm(texto):
    texto = unicodedata.normalize("NFKD", str(texto or "")).encode("ascii", "ignore").decode()
    return " ".join(texto.lower().replace("_", " ").split())


COLUMNAS = {
    "b": ["bloque"],
    "n": ["nave"],
    "l": ["lado"],
    "c": ["cama"],
    "v": ["variedad"],
    "p": ["total plantas", "plantas", "total de plantas"],
    "piloto": ["piloto", "cama piloto"],
}
# Opcionales
OPCIONALES = {
    "g": ["piloto/homogenea", "piloto homogenea", "grupo"],  # grupo de camas: "1" y "1P" (P = cama piloto)
    "flor": ["flor"],
}
VERDADERO = {"verdadero", "true", "1", "si", "x", "piloto", "yes", "v"}


def texto(valor):
    if valor is None:
        return ""
    if isinstance(valor, float) and valor.is_integer():
        valor = int(valor)
    return str(valor).strip()


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("excel", help="Archivo Excel del plano de siembra")
    ap.add_argument("--hoja", help="Nombre de la hoja (por defecto la primera)")
    ap.add_argument("--bloques", nargs="*", help="Solo incluir estos bloques (opcional)")
    ap.add_argument("--flor", default="Statice", help="Solo filas de esta flor si existe la columna Flor (por defecto Statice)")
    ap.add_argument("--salida", default=os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "datos", "siembra.js"))
    a = ap.parse_args()

    libro = openpyxl.load_workbook(a.excel, data_only=True)
    if a.hoja and a.hoja not in libro.sheetnames:
        sys.exit(f"No existe la hoja '{a.hoja}'. Hojas disponibles: {', '.join(libro.sheetnames)}")
    hoja = libro[a.hoja] if a.hoja else libro[libro.sheetnames[0]]
    filas = hoja.iter_rows(values_only=True)

    encabezado = None
    for fila in filas:  # busca la fila de encabezados (puede no ser la primera)
        nombres = [norm(x) for x in fila]
        if "bloque" in nombres and "cama" in nombres:
            encabezado = nombres
            break
    if not encabezado:
        sys.exit("No encontré una fila de encabezados con 'Bloque' y 'Cama'.")

    idx = {}
    for clave, alias in COLUMNAS.items():
        for nombre in alias:
            if nombre in encabezado:
                idx[clave] = encabezado.index(nombre)
                break
        else:
            sys.exit(f"Falta la columna {alias[0].title()}. Encabezados leídos: {encabezado}")

    for clave, alias in OPCIONALES.items():
        for nombre in alias:
            if nombre in encabezado:
                idx[clave] = encabezado.index(nombre)
                break

    filtro = {texto(b) for b in a.bloques} if a.bloques else None
    camas, omitidas = [], 0
    for fila in filas:
        if fila is None or all(x is None for x in fila):
            continue
        b = texto(fila[idx["b"]])
        if not b or (filtro and b not in filtro):
            omitidas += 0 if not b else 1
            continue
        try:
            plantas = int(round(float(fila[idx["p"]] or 0)))
        except (TypeError, ValueError):
            plantas = 0
        if "flor" in idx and a.flor and norm(fila[idx["flor"]]) != norm(a.flor):
            continue
        piloto_valor = fila[idx["piloto"]]
        piloto = piloto_valor is True or norm(piloto_valor) in VERDADERO
        grupo = texto(fila[idx["g"]]).upper() if "g" in idx else ""
        if grupo.endswith("P"):  # "1P" marca la cama piloto del grupo 1
            piloto = True
        grupo = grupo.rstrip("P").strip()
        cama = {
            "b": b,
            "n": texto(fila[idx["n"]]),
            "l": texto(fila[idx["l"]]).upper(),
            "c": texto(fila[idx["c"]]),
            "v": texto(fila[idx["v"]]),
            "p": plantas,
            "piloto": piloto,
        }
        if grupo:
            cama["g"] = grupo
        camas.append(cama)

    def orden(x):
        return (0, int(x)) if x.isdigit() else (1, x)

    datos = {
        "generado": dt.datetime.now().strftime("%Y-%m-%d %H:%M"),
        "origen": f"{os.path.basename(a.excel)} / {hoja.title}",
        "bloques": sorted({c["b"] for c in camas}, key=orden),
        "variedades": sorted({c["v"] for c in camas if c["v"]}),
        "camas": camas,
    }
    os.makedirs(os.path.dirname(os.path.abspath(a.salida)), exist_ok=True)
    with open(a.salida, "w", encoding="utf-8") as f:
        f.write("// Generado por scripts/excel_a_siembra.py. No editar a mano.\n")
        f.write("window.SIEMBRA = ")
        json.dump(datos, f, ensure_ascii=False, separators=(",", ":"))
        f.write(";\n")

    pilotos = sum(1 for c in camas if c["piloto"])
    if any("g" in c for c in camas):
        grupos = {}
        for c in camas:
            grupos.setdefault((c["b"], c.get("g", "")), []).append(c)
        for (b, g), cs in sorted(grupos.items()):
            n = sum(1 for c in cs if c["piloto"])
            if n != 1:
                print(f"AVISO: bloque {b}, grupo {g or '(sin grupo)'} tiene {n} camas piloto.")
    print(f"Listo: {len(camas)} camas, {pilotos} camas piloto, {len(datos['bloques'])} bloques, "
          f"{len(datos['variedades'])} variedades -> {os.path.abspath(a.salida)}")
    if not pilotos:
        print("ATENCIÓN: ninguna cama está marcada como piloto (VERDADERO).")


if __name__ == "__main__":
    main()
