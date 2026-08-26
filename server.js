const express = require("express");
const { google } = require("googleapis");

const app = express();

app.use(express.json());
app.use(express.urlencoded({ extended: true }));

const PORT = process.env.PORT || 10000;

const SPREADSHEET_ID = process.env.GOOGLE_SHEET_ID;
const SERVICE_ACCOUNT_BASE64 =
  process.env.GOOGLE_SERVICE_ACCOUNT_JSON_BASE64;

// שמות הגיליונות קבועים בקוד.
const DONORS_SHEET = "בחורים";
const FUNDRAISERS_SHEET = "מתרימים";

// מיקום העמודות.
const DONOR_CODE_COLUMN = 0;      // A.
const DONOR_NAME_COLUMN = 1;      // B.
const FUNDRAISER_NAME_COLUMN = 4; // E.
const DONATION_AMOUNT_COLUMN = 5; // F.

function clean(value) {
  return String(value ?? "")
    .trim()
    .replace(/\s+/g, " ");
}

function readGoogleCredentials() {
  if (!SERVICE_ACCOUNT_BASE64) {
    throw new Error("Missing GOOGLE_SERVICE_ACCOUNT_JSON_BASE64");
  }

  const jsonText = Buffer.from(
    SERVICE_ACCOUNT_BASE64,
    "base64"
  ).toString("utf8");

  return JSON.parse(jsonText);
}

function getSheetsClient() {
  const credentials = readGoogleCredentials();

  const auth = new google.auth.GoogleAuth({
    credentials,
    scopes: [
      "https://www.googleapis.com/auth/spreadsheets"
    ]
  });

  return google.sheets({
    version: "v4",
    auth
  });
}

function getParameter(req, names) {
  for (const name of names) {
    if (
      req.query &&
      req.query[name] !== undefined &&
      clean(req.query[name]) !== ""
    ) {
      return clean(req.query[name]);
    }

    if (
      req.body &&
      req.body[name] !== undefined &&
      clean(req.body[name]) !== ""
    ) {
      return clean(req.body[name]);
    }
  }

  return "";
}

function validAmount(amount) {
  const number = Number(
    String(amount)
      .replace(/,/g, "")
      .replace(/[^\d.-]/g, "")
  );

  return Number.isFinite(number) && number > 0;
}

function yemotResponse(message, statusCode = 200) {
  const finalMessage = clean(message).replace(/[.!?]+$/g, "") + ".";

  const responseText =
    "id_list_message=t-" +
    finalMessage +
    "\n" +
    "api_end_goto=/";

  return responseText;
}

function sendYemotResponse(res, message, statusCode = 200) {
  res.status(statusCode);
  res.set("Content-Type", "text/plain; charset=utf-8");
  return res.send(yemotResponse(message, statusCode));
}

async function getSheetData(sheets, range) {
  const result = await sheets.spreadsheets.values.get({
    spreadsheetId: SPREADSHEET_ID,
    range: range,
    majorDimension: "ROWS"
  });

  return result.data.values || [];
}

app.get("/", (req, res) => {
  res.status(200).send("Yemot Google Sheets server is active.");
});

app.get("/health", (req, res) => {
  res.status(200).json({
    ok: true,
    service: "yemot-google-sheets"
  });
});

app.all("/donation", async (req, res) => {
  try {
    if (!SPREADSHEET_ID) {
      return sendYemotResponse(
        res,
        "חסר מזהה קובץ Google Sheets במערכת",
        500
      );
    }

    /*
     * אפשרות ראשונה לשליחת נתונים.
     *
     * fundraiser_code = קוד מתרים.
     * donor_code = קוד תורם.
     * amount = סכום התרומה.
     *
     * קיימות גם אפשרויות חלופיות למקרה שהמערכת
     * שולחת את הפרמטרים בשמות אחרים.
     */
    const fundraiserCode = getParameter(req, [
      "fundraiser_code",
      "fundraiser",
      "matrim_code",
      "kod_matrim",
      "code_fundraiser",
      "ApiParam1",
      "api_param1",
      "param1"
    ]);

    const donorCode = getParameter(req, [
      "donor_code",
      "donor",
      "donor_number",
      "kod_torem",
      "code_donor",
      "ApiParam2",
      "api_param2",
      "param2"
    ]);

    const amount = getParameter(req, [
      "amount",
      "sum",
      "donation",
      "donation_amount",
      "shem_amount",
      "ApiParam3",
      "api_param3",
      "param3"
    ]);

    if (!fundraiserCode) {
      return sendYemotResponse(res, "לא התקבל קוד מתרים", 400);
    }

    if (!donorCode) {
      return sendYemotResponse(res, "לא התקבל קוד תורם", 400);
    }

    if (!validAmount(amount)) {
      return sendYemotResponse(res, "סכום התרומה אינו תקין", 400);
    }

    const sheets = getSheetsClient();

    /*
     * חיפוש קוד המתרים בגיליון מתרימים.
     *
     * A = קוד המתרים.
     * B = שם המתרים.
     */
    const fundraisers = await getSheetData(
      sheets,
      "'" + FUNDRAISERS_SHEET + "'!A:B"
    );

    let fundraiserName = "";

    for (let rowIndex = 1; rowIndex < fundraisers.length; rowIndex++) {
      const row = fundraisers[rowIndex] || [];
      const sheetCode = clean(row[0]);

      if (sheetCode === fundraiserCode) {
        fundraiserName = clean(row[1]);
        break;
      }
    }

    if (!fundraiserName) {
      return sendYemotResponse(res, "קוד המתרים שגוי");
    }

    /*
     * קריאת הנתונים בגיליון בחורים.
     *
     * A = קוד תורם.
     * B = שם תורם.
     * E = שם מתרים.
     * F = סכום תרומה.
     */
    const donors = await getSheetData(
      sheets,
      "'" + DONORS_SHEET + "'!A:F"
    );

    let donorRowNumber = 0;
    let donorName = "";
    let existingFundraiser = "";
    let existingAmount = "";

    for (let rowIndex = 1; rowIndex < donors.length; rowIndex++) {
      const row = donors[rowIndex] || [];
      const sheetCode = clean(row[DONOR_CODE_COLUMN]);

      if (sheetCode === donorCode) {
        donorRowNumber = rowIndex + 1;
        donorName = clean(row[DONOR_NAME_COLUMN]);
        existingFundraiser = clean(row[FUNDRAISER_NAME_COLUMN]);
        existingAmount = clean(row[DONATION_AMOUNT_COLUMN]);
        break;
      }
    }

    if (!donorRowNumber) {
      return sendYemotResponse(res, "קוד התורם שגוי");
    }

    /*
     * לא דורסים נתונים קיימים.
     * אם E או F מלאים, לא מתבצע שום עדכון.
     */
    if (existingFundraiser || existingAmount) {
      return sendYemotResponse(
        res,
        "לתרומה זו כבר קיים עדכון במערכת והיא לא שונתה"
      );
    }

    /*
     * בדיקה נוספת מיד לפני העדכון.
     * העדכון נוגע אך ורק לטווח E:F.
     */
    const currentEF = await getSheetData(
      sheets,
      "'" + DONORS_SHEET + "'!E" +
        donorRowNumber +
        ":F" +
        donorRowNumber
    );

    const currentRow = currentEF[0] || [];
    const currentFundraiser = clean(currentRow[0]);
    const currentAmount = clean(currentRow[1]);

    if (currentFundraiser || currentAmount) {
      return sendYemotResponse(
        res,
        "לתרומה זו כבר קיים עדכון במערכת והיא לא שונתה"
      );
    }

    await sheets.spreadsheets.values.update({
      spreadsheetId: SPREADSHEET_ID,
      range:
        "'" +
        DONORS_SHEET +
        "'!E" +
        donorRowNumber +
        ":F" +
        donorRowNumber,
      valueInputOption: "USER_ENTERED",
      requestBody: {
        values: [
          [
            fundraiserName,
            amount
          ]
        ]
      }
    });

    return sendYemotResponse(
      res,
      "עודכן במערכת תרומה בסך " +
        amount +
        " על שם הבחור החשוב " +
        donorName +
        " שם המתרים " +
        fundraiserName
    );
  } catch (error) {
    console.error(error);

    return sendYemotResponse(
      res,
      "אירעה תקלה בעדכון המערכת נא לנסות שוב מאוחר יותר",
      500
    );
  }
});

app.listen(PORT, () => {
  console.log("Server started on port " + PORT);
});
