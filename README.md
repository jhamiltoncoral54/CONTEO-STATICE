# Conteo Statice · Flores Ubaté S.A.S.

Aplicación web para estimar los tallos de Statice que saldrán a corte en las próximas 1 a 6 semanas, a partir del conteo de 10 plantas en la cama piloto de cada nave.

Son **dos aplicativos** que comparten el plano de siembra y la misma base de datos:

- **Operario** (`index.html`, página principal `/`): pestañas *Conteo* y *Falta por contar*. No muestra nada de la central.
- **Central** (`central.html`, en `/central`): protegida con PIN. Registros, correcciones, borrado masivo, totales, curva y resumen para Excel.
- Funciona sin señal: los conteos quedan en el teléfono y se envían cada 15 segundos cuando vuelve la conexión.

**En línea:** operario https://conteo-statice.vercel.app · central https://conteo-statice.vercel.app/central
(La base de Upstash `upstash-kv-byzantine-prism` es la misma de Conteo Limonium.)

## Archivos

| Archivo | Para qué sirve |
|---|---|
| `index.html` | Aplicativo del operario |
| `central.html` | Aplicativo de la central (PIN) |
| `datos/siembra.js` | Plano de siembra (se genera con el script) |
| `scripts/excel_a_siembra.py` | Convierte el Excel del plano en `datos/siembra.js` |
| `api/conteos.js` | Función de Vercel que guarda los conteos en Upstash Redis (Vercel KV) |
| `api/plano.js` y `plano.js` | Plano de siembra compartido: se sube en la central y llega a todos los teléfonos |
| `datos/fuente/` | Excel original del plano de siembra |
| `img/etapa-1.jpg` … `etapa-6.jpg` | Fotos de referencia de cada etapa (de la guía de puntos fenológicos Besos) |
| `scripts/generar_demo.js` | Crea `demo/index.html` y `demo/central.html`, versión de prueba sin servidor |
| `scripts/servidor_local.js` | Servidor para probar en el computador sin Vercel |

## 1. Cargar el plano de siembra

El Excel debe tener las columnas **Bloque, Nave, Lado, Cama, Variedad, Total plantas, Piloto** (VERDADERO/FALSO) y, opcionalmente, **Piloto/homogenea** y **Flor**. El plano actual está en `datos/fuente/PLANO DE SIEMBRA SAZ.xlsx` (6 bloques, 552 camas, 133 camas piloto).

Para actualizarlo, reemplace ese archivo por el nuevo reporte y ejecute:

```bash
pip install openpyxl
python scripts/excel_a_siembra.py "datos/fuente/PLANO DE SIEMBRA SAZ.xlsx" --hoja Sheet1
# Opcional: solo algunos bloques
python scripts/excel_a_siembra.py plano.xlsx --hoja Statice --bloques 10 11 12
```

Esto reemplaza `datos/siembra.js`. Súbalo a GitHub y Vercel publica el cambio solo.
El script solo toma las filas cuya Flor es Statice (cámbielo con `--flor`).

**Cómo se agrupan las camas:** la columna *Piloto/homogenea* define los grupos dentro de cada bloque: las camas `1` forman el grupo 1 y la cama `1P` es su piloto. La "P" basta para marcar la piloto, aunque la columna *Piloto* diga FALSO. Si el Excel no trae esa columna, cada piloto representa las camas de su nave y variedad. La nave es la suma de sus grupos (lado A y lado B).

### Subir el plano desde la central (recomendado)

En la central, pestaña **Plano**, elija el Excel y toque **Guardar y actualizar** (pide el PIN de la central). El Excel se lee en el navegador y se guarda en la base de datos un plano por cada flor de la columna *Flor*. Los teléfonos lo detectan en menos de 15 segundos y muestran el aviso **Actualizar**.

**Statice y Limonium a la vez:** en Vercel, conecte los dos proyectos (CONTEO-STATICE y Conteo-Limonium) a la **misma** base de Upstash (Storage → Connect Project). Así, subir el plano en cualquiera de las dos centrales actualiza las dos apps. Los conteos no se mezclan: cada app usa sus propias claves. El archivo `plano.js` es el mismo en los dos repositorios.

El `datos/siembra.js` del repositorio queda como respaldo cuando todavía no se ha subido ningún plano.

## 2. Cálculos

- Tallos por planta = tallos contados ÷ 10
- Tallos estimados del grupo = tallos por planta × total de plantas del grupo de camas de la piloto
- El conteo se hace en 6 etapas según la guía de puntos fenológicos (variedad Besos): a 58, 51, 44, 37, 30 y 20 días del corte, en ese orden.
- Semana de corte de cada etapa = semana de (fecha del conteo + días de la etapa). Ej.: conteo el 16 dic 2026 en la etapa de 58 días → corte el 12 feb 2027, semana 202706.
- Los días se cambian en `CONFIG.etapas` y, por variedad, en `CONFIG.diasPorVariedad` (al inicio del script de `index.html`). Cada registro guarda los días con que se calculó.
- Semanas de domingo a sábado, formato AAAASS. La semana pertenece al año de su jueves (semana 202702 = 10 al 16 de enero de 2027).
- Si una cama piloto tiene varios conteos, en la central vale el más reciente para cada semana de corte.

## 3. Publicar en GitHub y Vercel

1. Cree un repositorio en GitHub y suba todos estos archivos.
2. En [vercel.com](https://vercel.com) → **Add New… → Project** → importe el repositorio. No hay que configurar nada de compilación (Framework: *Other*).
3. En el proyecto de Vercel → **Storage** → cree o conecte una base **Upstash Redis** (Marketplace). Vercel agrega solas las variables `KV_REST_API_URL` y `KV_REST_API_TOKEN`.
4. En **Settings → Environment Variables** agregue `CENTRAL_PIN` con el PIN de la central. Si no la crea, el PIN es `1234`.
5. Vuelva a desplegar (**Deployments → Redeploy**) para que tome las variables.

La página principal es el operario; la central queda en `https://SU-PROYECTO.vercel.app/central`.

## 4. Probar en el computador

```bash
node scripts/servidor_local.js
# http://localhost:3000  y  http://localhost:3000/central  (PIN 1234)
```

Usa una base de datos en memoria; se borra al cerrar.

## API (`/api/conteos`)

| Método | Uso |
|---|---|
| `GET /api/conteos?bloque=&semana=&fecha=` | Lista registros (filtros opcionales) |
| `POST /api/conteos` | Crea uno o varios registros (`{registros:[...]}`). Corregir uno existente requiere cabecera `x-pin` |
| `DELETE /api/conteos?id=ID` | Borra uno (el mismo teléfono que lo creó, o con `x-pin`) |
| `DELETE /api/conteos` con `{ids:[...]}` | Borrado masivo (requiere `x-pin`) |

## Ajustes rápidos

Al inicio del `<script>` de `index.html` y de `central.html` (mantener iguales en los dos), en `CONFIG`: plantas por muestra (10), días de cada etapa, intervalo de sincronización (15 s) y rutas de las imágenes.
