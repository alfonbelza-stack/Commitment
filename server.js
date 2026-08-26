const express = require("express");
const { google } = require("googleapis");

const app = express();

app.use(express.json());
app.use(express.urlencoded({ extended: true }));

const PORT = process.env.PORT || 3000;

const SPREADSHEET_ID = process.env.GOOGLE_SHEET_ID;
const DONORS_SHEET_NAME = process.env.DONORS_SHEET_NAME || "בחורים";
const FUNDRAISERS_SHEET_NAME =
  process.env.FUNDRAISERS_SHEET_NAME || "מתרימים";

function normalize(value) {
  return String(value ?? "")
    .trim()
    .replace(/\s+/g, " ");
}

function getGoogleCredentials() {
  try {
    if (process.env.GOOGLE_SERVICE_ACCOUNT_JSON_BASE64) {
      const json = Buffer.from(
        process.env.GOOGLE_SERVICE_ACCOUNT_JSON_BASE64,
        "base64"
      ).toString("utf8");

      return JSON.parse(json);
    }

    if (process.env.GOOGLE_SERVICE_ACCOUNT_JSON) {
      return JSON.parse(process.env.GOOGLE_SERVICE_ACCOUNT_JSON);
    }

    throw new Error("Google credentials were not configured");
  } catch (error) {
    throw new Error("Invalid Google service account credentials");
  }
}

function getSheetsClient() {
  const credentials = getGoogleCredentials();

  const auth = new google.auth.GoogleAuth({
    credentials,
    scopes: ["https://www.googleapis.com/auth/spreadsheets"]
  });

  return google.sheets({
    version: "v4",
    auth
  });
}

function getParameter(req, names) {
  for (const name of names) {
    if (req.query && req.query[name] !== undefined) {
      return req.query[name];
    }

    if (req.body && req.body[name] !== undefined) {
      return req.body[name];
    }
  }

  return "";
}

function yemotResponse(message) {
  return [
    `id_list_message=t-${message}`,
    "api_end_goto=/"
  ].join("\n");
}

function sendYemotResponse(res, message, statusCode = 200) {
  res.status(statusCode);
  res.set("Content-Type", "text/plain; charset=utf-8");
  return res.send(yemotResponse(message));
}

function isValidAmount(amount) {
  const cleaned = String(amount)
    .trim()
    .replace(/,/g, "");

  const number = Number(cleaned);

  return Number.isFinite(number) && number > 0;
}

async function getSheetValues(sheets, range) {
  const result = await sheets.spreadsheets.values.get({
    spreadsheetId: SPREADSHEET_ID,
    range,
    majorDimension: "ROWS"
  });

  return result.data.values || [];
}

app.get("/", (req, res) => {
  res.status(200).send("Yemot Google Sheets API is running");
});

app.get("/health", (req, res) => {
  res.status(200).json({
    ok: true,
    service: "yemot-google-sheets-api"
  });
});

/*
  כתובת זו היא הכתובת שיש להגדיר בימות המשיח.

  אפשר לשלוח את הפרמטרים בשמות הבאים:

  קוד מתרים:
  fundraiser_code
  fundraiser
  matרים
  matרים_code
  kod_matרים

  קוד תורם:
  donor_code
  donor
  donor_number
  kod_torem

  סכום:
  amount
  sum
  donation
  donation_amount
*/
app.all("/donation", async (req, res) => {
  try {
    if (!SPREADSHEET_ID) {
      return sendYemotResponse(
        res,
        "חסר במערכת מזהה קובץ Google Sheets",
        500
      );
    }

    const fundraiserCode = normalize(
      getParameter(req, [
        "fundraiser_code",
        "fundraiser",
        "matrim_code",
        "kod_matrim",
        "מתרים",
        "קוד_מתרים"
      ])
    );

    const donorCode = normalize(
      getParameter(req, [
        "donor_code",
        "donor",
        "donor_number",
        "kod_torem",
        "תורם",
        "קוד_תורם"
      ])
    );

    const amount = normalize(
      getParameter(req, [
        "amount",
        "sum",
        "donation",
        "donation_amount",
        "סכום"
      ])
    );

    if (!fundraiserCode) {
      return sendYemotResponse(res, "לא התקבל קוד מתרים.", 400);
    }

    if (!donorCode) {
      return sendYemotResponse(res, "לא התקבל קוד תורם.", 400);
    }

    if (!isValidAmount(amount)) {
      return sendYemotResponse(res, "סכום התרומה אינו תקין.", 400);
    }

    const sheets = getSheetsClient();

    // קריאת קוד המתרים ושמו: עמודות A:B
    const fundraisers = await getSheetValues(
      sheets,
      `'${FUNDRAISERS_SHEET_NAME}'!A:B`
    );

    let fundraiserName = null;

    for (let i = 1; i < fundraisers.length; i++) {
      const row = fundraisers[i] || [];
      const codeInSheet = normalize(row[0]);

      if (codeInSheet === fundraiserCode) {
        fundraiserName = normalize(row[1]);
        break;
      }
    }

    if (!fundraiserName) {
      return sendYemotResponse(res, "קוד המתרים שגוי.");
    }

    // קריאת עמודות A:F בגיליון בחורים
    const donors = await getSheetValues(
      sheets,
      `'${DONORS_SHEET_NAME}'!A:F`
    );

    let donorRowNumber = null;
    let donorName = null;
    let existingFundraiser = "";
    let existingAmount = "";

    for (let i = 1; i < donors.length; i++) {
      const row = donors[i] || [];
      const codeInSheet = normalize(row[0]);

      if (codeInSheet === donorCode) {
        donorRowNumber = i + 1;
        donorName = normalize(row[1]);
        existingFundraiser = normalize(row[4]);
        existingAmount = normalize(row[5]);
        break;
      }
    }

    if (!donorRowNumber) {
      return sendYemotResponse(res, "קוד התורם שגוי.");
    }

    /*
      כדי לא לדרוס תרומה שכבר נשמרה:
      אם E או F מלאות, העדכון נחסם.
      כך גם מצב חלקי לא יימחק.
    */
    if (existingFundraiser || existingAmount) {
      return sendYemotResponse(
        res,
        "לתרומה זו כבר קיים עדכון במערכת והיא לא שונתה."
      );
    }

    /*
      עדכון מדויק של E:F בלבד.
      עמודות A:D אינן נשלחות לעדכון ולכן אינן משתנות.
    */
    await sheets.spreadsheets.values.update({
      spreadsheetId: SPREADSHEET_ID,
      range: `'${DONORS_SHEET_NAME}'!E${donorRowNumber}:F${donorRowNumber}`,
      valueInputOption: "USER_ENTERED",
      requestBody: {
        values: [[fundraiserName, amount]]
      }
    });

    return sendYemotResponse(
      res,
      `עודכן במערכת תרומה בסך ${amount} על שם הבחור החשוב ${donorName} שם המתרים ${fundraiserName}.`
    );
  } catch (error) {
    console.error("API error:", error);

    return sendYemotResponse(
      res,
      "אירעה תקלה בעדכון המערכת נא לנסות שוב מאוחר יותר.",
      500
    );
  }
});

app.listen(PORT, () => {
  console.log(`Server is running on port ${PORT}`);
});