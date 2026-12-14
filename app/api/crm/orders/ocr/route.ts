import { NextRequest, NextResponse } from "next/server";
import sharp, { type Sharp } from "sharp";

import { getOpenAI } from "@/lib/openai";
import {
  summarizeCatalogValidation,
  validateOrderItemsWithCatalog,
} from "@/lib/product-catalog";
import { requireCompanyAccess } from "@/lib/server-company";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type AnyItem = Record<string, any>;

type LiteralRow = {
  row_index: number;
  code: string | null;
  name: string | null;
  quantity: number | null;
  unit_price: number | null;
  discount: number | null;
  total: number | null;
};

function safeJsonParse(text: string) {
  try {
    return JSON.parse(text);
  } catch {
    const match = text.match(/\{[\s\S]*\}/);

    if (!match) {
      throw new Error("A IA nÃ£o retornou JSON vÃ¡lido.");
    }

    return JSON.parse(match[0]);
  }
}

function toNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === "") {
    return null;
  }

  if (typeof value === "number") {
    return Number.isFinite(value) ? value : null;
  }

  let text = String(value)
    .trim()
    .replace(/[R$\s]/gi, "");

  if (/^-?\d{1,3}(\.\d{3})+,\d+$/.test(text)) {
    text = text.replace(/\./g, "").replace(",", ".");
  } else if (text.includes(",") && text.includes(".")) {
    text = text.replace(/\./g, "").replace(",", ".");
  } else if (text.includes(",")) {
    text = text.replace(",", ".");
  }

  const parsed = Number(text);
  return Number.isFinite(parsed) ? parsed : null;
}

function normalizeCode(value: unknown): string | null {
  if (value === null || value === undefined) return null;

  const code = String(value).replace(/\D/g, "").trim();
  return code || null;
}

function normalizeName(value: unknown): string | null {
  if (value === null || value === undefined) return null;

  const name = String(value).replace(/\s+/g, " ").trim();
  return name || null;
}

function roundMoney(value: number) {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function rowMath(row: LiteralRow) {
  if (
    row.quantity === null ||
    row.unit_price === null ||
    row.total === null
  ) {
    return {
      valid: false,
      expected_total: null,
      difference: null,
      reason: "Campo numÃ©rico ilegÃ­vel.",
    };
  }

  /*
   * Regra documental dos espelhos PMG:
   * Valor Total = Quantidade Ã— Valor unitÃ¡rio.
   * A coluna Desconto Ã© informativa e nÃ£o Ã© subtraÃ­da novamente.
   */
  const expectedTotal = roundMoney(
    row.quantity * row.unit_price
  );
  const difference = roundMoney(
    Math.abs(expectedTotal - row.total)
  );
  const valid = difference <= 0.06;

  return {
    valid,
    expected_total: expectedTotal,
    difference,
    reason: valid
      ? null
      : `${row.quantity} Ã— ${row.unit_price.toFixed(
          2
        )} = ${expectedTotal.toFixed(
          2
        )}, mas o total lido foi ${row.total.toFixed(2)}.`,
  };
}

function normalizeRows(items: unknown): LiteralRow[] {
  if (!Array.isArray(items)) return [];

  return items
    .map((item: AnyItem, index: number) => ({
      row_index: Number(item?.row_index || index + 1),
      code: normalizeCode(item?.code),
      name: normalizeName(item?.name),
      quantity: toNumber(item?.quantity),
      unit_price: toNumber(item?.unit_price),
      discount: toNumber(item?.discount) ?? 0,
      total: toNumber(item?.total),
    }))
    .filter((item) => item.code || item.name)
    .sort((a, b) => a.row_index - b.row_index);
}

function extractionScore(rows: LiteralRow[]) {
  const codes = rows
    .map((row) => row.code)
    .filter(Boolean) as string[];

  const uniqueCodes = new Set(codes).size;
  const completeRows = rows.filter(
    (row) =>
      row.name &&
      row.quantity !== null &&
      row.unit_price !== null &&
      row.total !== null
  ).length;
  const validMathRows = rows.filter(
    (row) => rowMath(row).valid
  ).length;

  return (
    rows.length * 3 +
    uniqueCodes * 2 +
    completeRows * 3 +
    validMathRows * 6
  );
}

function imageDataUrl(buffer: Buffer) {
  return `data:image/png;base64,${buffer.toString("base64")}`;
}

async function prepareImages(original: Buffer) {
  const metadata = await sharp(original).metadata();

  const width = metadata.width || 0;
  const height = metadata.height || 0;

  if (!width || !height) {
    throw new Error("NÃ£o foi possÃ­vel identificar as dimensÃµes da imagem.");
  }

  /*
   * Os prints vÃªm do mesmo sistema, mas com resoluÃ§Ãµes e recortes diferentes.
   * Por isso usamos proporÃ§Ãµes, nÃ£o pixels fixos.
   */
  const scale =
    width < 700 || height < 500
      ? 5
      : width < 1100
        ? 4
        : 3;

  const tableTop = Math.max(
    0,
    Math.floor(height * 0.18)
  );
  const tableBottom = Math.min(
    height,
    Math.floor(height * 0.84)
  );
  const tableHeight = Math.max(
    1,
    tableBottom - tableTop
  );

  const numericLeft = Math.floor(width * 0.46);
  const numericWidth = Math.max(
    1,
    width - numericLeft
  );

  const enhance = (input: Sharp) =>
    input
      .resize({
        width: width * scale,
        kernel: sharp.kernel.lanczos3,
        withoutEnlargement: false,
      })
      .grayscale()
      .normalize()
      .sharpen({
        sigma: 1.2,
        m1: 1,
        m2: 2,
      })
      .png();

  const full = await enhance(
    sharp(original, { failOn: "none" })
  ).toBuffer();

  const table = await enhance(
    sharp(original, { failOn: "none" }).extract({
      left: 0,
      top: tableTop,
      width,
      height: tableHeight,
    })
  ).toBuffer();

  const numeric = await sharp(
    original,
    { failOn: "none" }
  )
    .extract({
      left: numericLeft,
      top: tableTop,
      width: numericWidth,
      height: tableHeight,
    })
    .resize({
      width: numericWidth * Math.max(scale, 5),
      kernel: sharp.kernel.lanczos3,
      withoutEnlargement: false,
    })
    .grayscale()
    .normalize()
    .sharpen({
      sigma: 1.3,
      m1: 1,
      m2: 2,
    })
    .png()
    .toBuffer();

  return {
    width,
    height,
    full,
    table,
    numeric,
  };
}

async function readFixedLayout(params: {
  full: Buffer;
  table: Buffer;
  numeric: Buffer;
}) {
  const prompt = `
VocÃª Ã© um TRANSCRITOR DE TABELAS do sistema PMG Atacadista.

As trÃªs imagens pertencem ao MESMO espelho:
1. imagem completa ampliada;
2. recorte ampliado da tabela;
3. recorte ampliado das colunas numÃ©ricas.

O layout Ã© sempre:
Item | Produto | Quantidade | Valor (R$) | Desconto (R$) | Valor Total (R$)

OBJETIVO:
Copiar literalmente o documento. NÃ£o interpretar unidade, nÃ£o converter
quantidade, nÃ£o consultar catÃ¡logo e nÃ£o trocar produto.

REGRAS ABSOLUTAS:
- Leia uma linha horizontal por vez, de cima para baixo.
- CÃ³digo, produto, quantidade, valor, desconto e total devem vir da MESMA linha.
- Use row_index 1, 2, 3... conforme a ordem visual.
- Preserve exatamente a quantidade impressa.
- "20,000" em Quantidade vira 20.
- "47,300" em Quantidade vira 47.3.
- "1.010,88" em valor vira 1010.88.
- Valor Total deve ser conferido visualmente no recorte numÃ©rico.
- A coluna Desconto Ã© apenas transcrita.
- NÃ£o use o desconto para alterar valor unitÃ¡rio ou total.
- Se um campo estiver realmente ilegÃ­vel, use null. Nunca invente.
- NÃ£o copie nÃºmeros da linha anterior ou posterior.
- NÃ£o corrija o nome com base no cÃ³digo.
- NÃ£o adicione unidade Ã  quantidade.
- Retorne SOMENTE JSON vÃ¡lido, sem markdown.

Formato:
{
  "order_number": string | null,
  "customer_id": string | null,
  "customer_name": string | null,
  "document": string | null,
  "seller_name": string | null,
  "seller_code": string | null,
  "payment_terms": string | null,
  "installments": number | null,
  "delivery_date": string | null,
  "address": string | null,
  "items": [
    {
      "row_index": number,
      "code": string | null,
      "name": string | null,
      "quantity": number | null,
      "unit_price": number | null,
      "discount": number | null,
      "total": number | null
    }
  ],
  "discount_total": number | null,
  "tax_total": number | null,
  "total": number | null,
  "raw_text": string,
  "ai_summary": string
}
`;

  const result = await getOpenAI().chat.completions.create({
    model: process.env.OPENAI_OCR_MODEL || "gpt-4o",
    temperature: 0,
    messages: [
      {
        role: "user",
        content: [
          { type: "text", text: prompt },
          {
            type: "image_url",
            image_url: {
              url: imageDataUrl(params.full),
              detail: "high",
            },
          },
          {
            type: "image_url",
            image_url: {
              url: imageDataUrl(params.table),
              detail: "high",
            },
          },
          {
            type: "image_url",
            image_url: {
              url: imageDataUrl(params.numeric),
              detail: "high",
            },
          },
        ],
      },
    ],
  });

  return safeJsonParse(
    result.choices[0]?.message?.content || "{}"
  );
}

async function repairInvalidRows(params: {
  table: Buffer;
  numeric: Buffer;
  header: AnyItem;
  rows: LiteralRow[];
}) {
  const invalidRows = params.rows
    .map((row) => ({
      ...row,
      validation: rowMath(row),
    }))
    .filter((row) => !row.validation.valid);

  if (!invalidRows.length) {
    return params.rows;
  }

  const prompt = `
VocÃª Ã© um REVISOR NUMÃ‰RICO de uma tabela PMG.

As imagens mostram a tabela completa e as colunas numÃ©ricas ampliadas.

A extraÃ§Ã£o abaixo possui linhas cuja conta nÃ£o fechou:
${JSON.stringify(invalidRows)}

Para cada row_index listado:
- releia a mesma linha horizontal;
- preserve cÃ³digo e nome da extraÃ§Ã£o;
- corrija APENAS quantity, unit_price, discount e total;
- nÃ£o use nÃºmeros de outra linha;
- para validar visualmente, Quantity Ã— Unit Price deve ser aproximadamente Total;
- a coluna Desconto Ã© informativa;
- se nÃ£o for possÃ­vel ler, mantenha null;
- retorne SOMENTE JSON vÃ¡lido.

Formato:
{
  "items": [
    {
      "row_index": number,
      "quantity": number | null,
      "unit_price": number | null,
      "discount": number | null,
      "total": number | null
    }
  ]
}
`;

  const result = await getOpenAI().chat.completions.create({
    model:
      process.env.OPENAI_OCR_REPAIR_MODEL ||
      process.env.OPENAI_OCR_MODEL ||
      "gpt-4o",
    temperature: 0,
    messages: [
      {
        role: "user",
        content: [
          { type: "text", text: prompt },
          {
            type: "image_url",
            image_url: {
              url: imageDataUrl(params.table),
              detail: "high",
            },
          },
          {
            type: "image_url",
            image_url: {
              url: imageDataUrl(params.numeric),
              detail: "high",
            },
          },
        ],
      },
    ],
  });

  const parsed = safeJsonParse(
    result.choices[0]?.message?.content || "{}"
  );
  const repairs = normalizeRows(
    (parsed?.items || []).map((item: AnyItem) => {
      const original = params.rows.find(
        (row) =>
          row.row_index ===
          Number(item?.row_index)
      );

      return {
        ...original,
        ...item,
        code: original?.code,
        name: original?.name,
      };
    })
  );

  const repairMap = new Map(
    repairs.map((row) => [row.row_index, row])
  );

  return params.rows.map((row) => {
    const repair = repairMap.get(row.row_index);

    if (!repair) return row;

    /*
     * SÃ³ aceitamos a correÃ§Ã£o se a nova linha melhorar a validaÃ§Ã£o.
     */
    const oldValid = rowMath(row).valid;
    const newValid = rowMath(repair).valid;

    if (!oldValid && newValid) {
      return repair;
    }

    return row;
  });
}

function getCatalogName(item: AnyItem): string | null {
  const candidates = [
    item?.catalog_name,
    item?.catalogName,
    item?.catalog_product_name,
    item?.catalogProductName,
    item?.product_name,
    item?.productName,
    item?.official_name,
    item?.officialName,
    item?.description,
    item?.product?.name,
    item?.product?.description,
    item?.catalogProduct?.name,
    item?.catalogProduct?.description,
    item?.matched_product?.name,
    item?.matchedProduct?.name,
    item?.matched?.name,
    item?.resolved_name,
    item?.resolvedName,
  ];

  const value = candidates.find(
    (candidate) =>
      typeof candidate === "string" &&
      candidate.trim()
  );

  return value
    ? String(value).trim()
    : null;
}

async function decorateWithCatalog(
  companyId: string,
  rows: LiteralRow[]
) {
  const validated =
    await validateOrderItemsWithCatalog(
      companyId,
      rows.map((row) => ({
        code: row.code,
        name: row.name,
        quantity: row.quantity,
        unit_price: row.unit_price,
        discount: row.discount,
        total: row.total,
      }))
    );

  return rows.map((row, index) => {
    const catalogItem =
      (validated as AnyItem[])?.[index] || {};
    const validation = rowMath(row);

    return {
      ...catalogItem,

      /*
       * CatÃ¡logo separado do documento.
       * Nunca substitui o texto ou os nÃºmeros transcritos.
       */
      catalog_name: getCatalogName(catalogItem),
      catalog_code:
        catalogItem?.catalog_code ||
        catalogItem?.catalogCode ||
        catalogItem?.official_code ||
        catalogItem?.officialCode ||
        catalogItem?.product?.code ||
        null,

      row_index: row.row_index,
      code: row.code,
      name: row.name,
      quantity: row.quantity,
      unit_price: row.unit_price,
      discount: row.discount,
      total: row.total,

      ocr_raw_code: row.code,
      ocr_raw_name: row.name,
      ocr_raw_quantity: row.quantity,
      ocr_raw_unit_price: row.unit_price,
      ocr_raw_discount: row.discount,
      ocr_raw_total: row.total,

      row_validation: validation,

      catalog_match: {
        ...(catalogItem?.catalog_match || {}),
        needs_review:
          Boolean(
            catalogItem?.catalog_match
              ?.needs_review
          ) || !validation.valid,
        literal_document_preserved: true,
      },

      needs_review:
        Boolean(catalogItem?.needs_review) ||
        Boolean(
          catalogItem?.catalog_match
            ?.needs_review
        ) ||
        !validation.valid,
    };
  });
}


function extractResponsesText(payload: any): string {
  if (typeof payload?.output_text === "string" && payload.output_text.trim()) {
    return payload.output_text.trim();
  }

  const parts: string[] = [];

  for (const output of Array.isArray(payload?.output) ? payload.output : []) {
    for (const content of Array.isArray(output?.content) ? output.content : []) {
      if (
        (content?.type === "output_text" || content?.type === "text") &&
        typeof content?.text === "string"
      ) {
        parts.push(content.text);
      }
    }
  }

  return parts.join("\n").trim();
}

async function callOpenAiPdf(params: {
  pdf: Buffer;
  filename: string;
  prompt: string;
}) {
  const apiKey = process.env.OPENAI_API_KEY;

  if (!apiKey) {
    throw new Error("OPENAI_API_KEY nÃ£o configurada no .env.");
  }

  const model =
    process.env.OPENAI_PDF_OCR_MODEL ||
    process.env.OPENAI_OCR_MODEL ||
    "gpt-4o";

  const response = await fetch("https://api.openai.com/v1/responses", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model,
      temperature: 0,
      input: [
        {
          role: "user",
          content: [
            {
              type: "input_file",
              filename: params.filename || "pedido-pmg.pdf",
              file_data: `data:application/pdf;base64,${params.pdf.toString("base64")}`,
              detail: "high",
            },
            {
              type: "input_text",
              text: params.prompt,
            },
          ],
        },
      ],
    }),
  });

  const payload = await response.json().catch(() => ({}));

  if (!response.ok) {
    const apiMessage =
      payload?.error?.message ||
      payload?.message ||
      `OpenAI retornou HTTP ${response.status}.`;

    throw new Error(`Falha ao ler PDF PMG: ${apiMessage}`);
  }

  const text = extractResponsesText(payload);

  if (!text) {
    throw new Error("A IA nÃ£o retornou conteÃºdo ao ler o PDF PMG.");
  }

  return safeJsonParse(text);
}

async function readPmgPdf(pdf: Buffer, filename: string) {
  const prompt = `
VocÃª Ã© um TRANSCRITOR DOCUMENTAL especializado no PDF de Venda/Entrega da PMG ComÃ©rcio de Frios e LaticÃ­nios.

IMPORTANTE:
Este PDF Ã© um formato DIFERENTE do espelho de pedido em imagem, mas a saÃ­da precisa ser EXATAMENTE compatÃ­vel com o sistema que jÃ¡ processa o espelho.

OBJETIVO:
Extrair literalmente os dados impressos no PDF e devolver o MESMO contrato JSON utilizado pelo leitor atual.

REGRAS ABSOLUTAS:
- NÃ£o invente dados.
- NÃ£o corrija nomes de produtos por conhecimento externo.
- NÃ£o consulte catÃ¡logo.
- Preserve o cÃ³digo do produto exatamente como aparece.
- O catÃ¡logo PMG serÃ¡ validado DEPOIS por outra etapa do sistema.
- Use "Venda - NÂº" como order_number.
- Em "Cliente: 10393 - GRAN LUCCA PIZZARIA", customer_id = "10393" e customer_name = "GRAN LUCCA PIZZARIA".
- Em "Vendedor: CLAYTON LIMA-5086", seller_name = "CLAYTON LIMA" e seller_code = "5086".
- document deve receber o CPF/CNPJ impresso no documento, mesmo quando o rÃ³tulo do relatÃ³rio vier como "CPF".
- payment_terms deve receber o texto de "Forma de Pagto.".
- delivery_date deve vir de "Data de entrega" e ser retornada no formato YYYY-MM-DD quando legÃ­vel.
- address deve receber o endereÃ§o de entrega completo impresso no topo do documento.
- discount_total deve usar o Desconto R$ do resumo. Se nÃ£o existir, use 0.
- tax_total: se nÃ£o houver imposto explicitamente impresso, use 0.
- total deve usar "Valor Total R$".
- raw_text deve resumir fielmente o texto documental relevante, sem inventar.
- ai_summary deve ser curto e factual.

TABELA DE PRODUTOS:
O PDF costuma ter:
Item | CÃ³digo | Produto | Unidade | Peso | Valor UnitÃ¡rio | Valor Total R$

Para cada item:
- row_index = ordem visual da linha.
- code = CÃ³digo.
- name = descriÃ§Ã£o literal do Produto.
- discount = 0 quando nÃ£o existir desconto por linha.
- unit_price = Valor UnitÃ¡rio.
- total = Valor Total da linha.
- quantity deve ser a QUANTIDADE FATURADA que fecha matematicamente com o valor unitÃ¡rio e o total.
- Quando a linha mostrar quantidade de peÃ§as E peso em KG, e o preÃ§o for por KG, use o PESO como quantity.
  Exemplo: "5 PÃ§. 19,750 KG 41,18 813,31" -> quantity = 19.75.
  A validaÃ§Ã£o esperada Ã© 19.75 Ã— 41.18 â‰ˆ 813.31.
- Quando nÃ£o houver peso faturÃ¡vel separado, use a quantidade impressa.
  Exemplo: "4 LATA 30,03 120,12" -> quantity = 4.
- "48,000 KG" vira 48.
- "1.594,56" vira 1594.56.
- Se uma linha nÃ£o fechar, NÃƒO pegue nÃºmeros de outra linha. Deixe o campo duvidoso como null.

RETORNE SOMENTE JSON VÃLIDO:
{
  "order_number": string | null,
  "customer_id": string | null,
  "customer_name": string | null,
  "document": string | null,
  "seller_name": string | null,
  "seller_code": string | null,
  "payment_terms": string | null,
  "installments": number | null,
  "delivery_date": string | null,
  "address": string | null,
  "items": [
    {
      "row_index": number,
      "code": string | null,
      "name": string | null,
      "quantity": number | null,
      "unit_price": number | null,
      "discount": number | null,
      "total": number | null
    }
  ],
  "discount_total": number | null,
  "tax_total": number | null,
  "total": number | null,
  "raw_text": string,
  "ai_summary": string
}
`;

  return callOpenAiPdf({
    pdf,
    filename,
    prompt,
  });
}

async function repairInvalidPdfRows(params: {
  pdf: Buffer;
  filename: string;
  header: AnyItem;
  rows: LiteralRow[];
}) {
  const invalidRows = params.rows
    .map((row) => ({
      ...row,
      validation: rowMath(row),
    }))
    .filter((row) => !row.validation.valid);

  if (!invalidRows.length) {
    return params.rows;
  }

  const prompt = `
VocÃª Ã© um REVISOR NUMÃ‰RICO do PDF de Venda/Entrega PMG.

O PDF original estÃ¡ anexado.
As linhas abaixo foram extraÃ­das, mas a conta quantity Ã— unit_price â‰ˆ total nÃ£o fechou:

${JSON.stringify(invalidRows)}

REGRAS:
- Releia SOMENTE essas linhas no PDF.
- Preserve row_index, code e name.
- Corrija apenas quantity, unit_price, discount e total.
- Em linhas vendidas por peso, use o peso em KG como quantity quando ele for a base do valor faturado.
- Em linhas vendidas por unidade/pacote/lata/fardo sem peso faturÃ¡vel separado, use a quantidade impressa.
- Nunca mova nÃºmeros de uma linha para outra.
- Se nÃ£o der para confirmar, mantenha null.
- Retorne somente JSON vÃ¡lido.

Formato:
{
  "items": [
    {
      "row_index": number,
      "quantity": number | null,
      "unit_price": number | null,
      "discount": number | null,
      "total": number | null
    }
  ]
}
`;

  const parsed = await callOpenAiPdf({
    pdf: params.pdf,
    filename: params.filename,
    prompt,
  });

  const repairs = normalizeRows(
    (parsed?.items || []).map((item: AnyItem) => {
      const original = params.rows.find(
        (row) => row.row_index === Number(item?.row_index)
      );

      return {
        ...original,
        ...item,
        code: original?.code,
        name: original?.name,
      };
    })
  );

  const repairMap = new Map(
    repairs.map((row) => [row.row_index, row])
  );

  return params.rows.map((row) => {
    const repair = repairMap.get(row.row_index);

    if (!repair) return row;

    const oldValid = rowMath(row).valid;
    const newValid = rowMath(repair).valid;

    if (!oldValid && newValid) {
      return repair;
    }

    return row;
  });
}

async function processPmgPdf(params: {
  companyId: string;
  original: Buffer;
  filename: string;
}) {
  const first = await readPmgPdf(
    params.original,
    params.filename
  );

  let rows = normalizeRows(first?.items);

  if (!rows.length) {
    throw new Error(
      "Nenhuma linha de produto foi identificada no PDF PMG."
    );
  }

  const originalScore = extractionScore(rows);

  rows = await repairInvalidPdfRows({
    pdf: params.original,
    filename: params.filename,
    header: first,
    rows,
  });

  const repairedScore = extractionScore(rows);

  const items = await decorateWithCatalog(
    params.companyId,
    rows
  );

  const validation =
    summarizeCatalogValidation(items);

  const invalidRows = items.filter(
    (item: AnyItem) =>
      !item?.row_validation?.valid
  ).length;

  const extracted = {
    ...first,
    items,
    document_items: rows,

    extraction_mode:
      "pmg_pdf_native_file_input",
    source_format: "pdf_pmg",
    literal_document_preserved: true,
    conversions_applied: false,

    pdf_analysis: {
      filename: params.filename,
      original_score: originalScore,
      final_score: repairedScore,
    },

    catalog_validation: validation,

    row_validation_summary: {
      total: items.length,
      valid:
        items.length - invalidRows,
      review: invalidRows,
    },

    ai_summary:
      invalidRows > 0
        ? `PDF PMG transcrito. ${invalidRows} linha(s) precisam de revisÃ£o numÃ©rica. A validaÃ§Ã£o de catÃ¡logo foi aplicada no mesmo fluxo do espelho.`
        : "PDF PMG transcrito. Todas as linhas fecharam matematicamente e passaram pelo mesmo fluxo de validaÃ§Ã£o de catÃ¡logo do espelho.",
  };

  return {
    extracted,
    validation,
  };
}


export async function POST(req: NextRequest) {
  try {
    const access =
      await requireCompanyAccess(req);
    const companyId = access.companyId;

    const form = await req.formData();
    const file = form.get("file");

    if (!(file instanceof File)) {
      return NextResponse.json(
        {
          error:
            "Envie uma imagem do espelho ou um PDF do pedido PMG.",
        },
        { status: 400 }
      );
    }

    if (!process.env.OPENAI_API_KEY) {
      return NextResponse.json(
        {
          error:
            "OPENAI_API_KEY nÃ£o configurada no .env.",
        },
        { status: 500 }
      );
    }

    const allowedTypes = new Set([
      "image/png",
      "image/jpeg",
      "image/jpg",
      "image/webp",
      "application/pdf",
    ]);

    if (
      file.type &&
      !allowedTypes.has(file.type)
    ) {
      return NextResponse.json(
        {
          error:
            "Formato invÃ¡lido. Envie PNG, JPG, JPEG, WEBP ou PDF.",
        },
        { status: 400 }
      );
    }

    if (file.size > 12 * 1024 * 1024) {
      return NextResponse.json(
        {
          error:
            "O arquivo deve ter no mÃ¡ximo 12 MB.",
        },
        { status: 400 }
      );
    }

    const original = Buffer.from(
      await file.arrayBuffer()
    );

    const isPdf =
      file.type === "application/pdf" ||
      file.name.toLowerCase().endsWith(".pdf");

    if (isPdf) {
      const pdfResult =
        await processPmgPdf({
          companyId,
          original,
          filename:
            file.name || "pedido-pmg.pdf",
        });

      return NextResponse.json({
        ok: true,
        extracted:
          pdfResult.extracted,
        provider: "openai",
        imageStored: false,
        catalogValidation:
          pdfResult.validation,
        literalDocumentPreserved:
          true,
        conversionsApplied: false,
        sourceFormat: "pdf_pmg",
      });
    }

    /*
     * IMPORTANTE:
     * A partir daqui permanece o fluxo ORIGINAL de imagem.
     * PDF entra por um caminho paralelo e nÃ£o altera o OCR que jÃ¡ funcionava.
     */
    const prepared =
      await prepareImages(original);

    const first =
      await readFixedLayout({
        full: prepared.full,
        table: prepared.table,
        numeric: prepared.numeric,
      });

    let rows = normalizeRows(first?.items);

    if (!rows.length) {
      return NextResponse.json(
        {
          error:
            "Nenhuma linha de produto foi identificada.",
        },
        { status: 422 }
      );
    }

    const originalScore =
      extractionScore(rows);

    rows = await repairInvalidRows({
      table: prepared.table,
      numeric: prepared.numeric,
      header: first,
      rows,
    });

    const repairedScore =
      extractionScore(rows);

    const items =
      await decorateWithCatalog(
        companyId,
        rows
      );

    const validation =
      summarizeCatalogValidation(items);

    const invalidRows = items.filter(
      (item: AnyItem) =>
        !item?.row_validation?.valid
    ).length;

    const extracted = {
      ...first,
      items,
      document_items: rows,

      extraction_mode:
        "fixed_layout_enhanced_adaptive_repair",
      literal_document_preserved: true,
      conversions_applied: false,

      image_analysis: {
        original_width: prepared.width,
        original_height: prepared.height,
        original_score: originalScore,
        final_score: repairedScore,
      },

      catalog_validation: validation,

      row_validation_summary: {
        total: items.length,
        valid:
          items.length - invalidRows,
        review: invalidRows,
      },

      ai_summary:
        invalidRows > 0
          ? `Espelho transcrito literalmente. ${invalidRows} linha(s) ainda precisam de revisÃ£o numÃ©rica. Nenhuma conversÃ£o comercial foi aplicada.`
          : "Espelho transcrito literalmente. Todas as linhas fecharam matematicamente. Nenhuma conversÃ£o comercial foi aplicada.",
    };

    return NextResponse.json({
      ok: true,
      extracted,
      provider: "openai",
      imageStored: false,
      catalogValidation: validation,
      literalDocumentPreserved: true,
      conversionsApplied: false,
    });
  } catch (error: unknown) {
    console.error(
      "[POST /api/crm/orders/ocr]",
      error
    );

    const message =
      error instanceof Error
        ? error.message
        : "Erro ao ler o pedido.";

    const status =
      message.includes("nÃ£o identificado") ||
      message.includes("sem acesso")
        ? 401
        : 500;

    return NextResponse.json(
      { error: message },
      { status }
    );
  }
}
