const express = require("express");

const app = express();

app.use(express.json());
app.use(express.urlencoded({ extended: true }));

const PORT = process.env.PORT || 10000;
const GOOGLE_APPS_SCRIPT_URL = process.env.GOOGLE_APPS_SCRIPT_URL;

function getValue(req, name) {
  if (req.query && req.query[name] !== undefined) {
    return String(req.query[name]).trim();
  }

  if (req.body && req.body[name] !== undefined) {
    return String(req.body[name]).trim();
  }

  return "";
}

app.get("/", (req, res) => {
  res.send("Yemot server is active.");
});

app.all("/donation", async (req, res) => {
  try {
    if (!GOOGLE_APPS_SCRIPT_URL) {
      return res
        .type("text")
        .send("id_list_message=t-כתובת המערכת אינה מוגדרת.");
    }

    const fundraiserCode = getValue(
      req,
      "fundraiser_code"
    );
    
    const donorCode = getValue(
      req,
      "donor_code"
    );
    
    const amount = getValue(
      req,
      "amount"
    );
    
    const paymentType = getValue(
      req,
      "payment_type"
    );

    const ApiPhone = getValue(
      req,
      "ApiPhone"
    );
    
    const creditCardCode = getValue(
      req,
      "CreditCard_CODE"
    );

    const addConfirm = getValue(req, "add_confirm");
    const apiCallId = getValue(req, "ApiCallId");
    const url = new URL(GOOGLE_APPS_SCRIPT_URL);

    url.searchParams.set("fundraiser_code", fundraiserCode);
    url.searchParams.set("donor_code", donorCode);
    url.searchParams.set("amount", amount);
    url.searchParams.set("payment_type", paymentType);
    url.searchParams.set("CreditCard_CODE", creditCardCode);
    url.searchParams.set("add_confirm", addConfirm);
    url.searchParams.set("ApiCallId", apiCallId);
    url.searchParams.set("ApiPhone", ApiPhone);

    const googleResponse = await fetch(url);

    const text = await googleResponse.text();

    // מעביר לימות רק את תשובת ההודעה.
    // אין כאן api_end_goto, כי הוא מוגדר אצלך בימות.
    return res
      .status(200)
      .set("Content-Type", "text/plain; charset=utf-8")
      .send(text);
  } catch (error) {
    console.error(error);

    return res
      .status(200)
      .set("Content-Type", "text/plain; charset=utf-8")
      .send("id_list_message=t-אירעה תקלה בעדכון המערכת.");
  }
});

// =====================================================
// תוספות: שלושה קישורים חדשים
// =====================================================

// 1. קישור קצר ל-Cron-job
// כתובת:
// https://commitment-5wo2.onrender.com/ping
app.get("/ping", (req, res) => {
  res
    .status(200)
    .type("text/plain")
    .send("OK");
});


// פונקציה כללית לקריאה ל-Google Apps Script
async function callGoogleAppsScript(params) {
  const readScriptUrl =
    process.env.GOOGLE_READ_SCRIPT_URL || GOOGLE_APPS_SCRIPT_URL;

  if (!readScriptUrl) {
    throw new Error("Google Apps Script URL is not configured");
  }

  const url = new URL(readScriptUrl);

  for (const [key, value] of Object.entries(params)) {
    url.searchParams.set(key, value || "");
  }

  const response = await fetch(url);

  if (!response.ok) {
    throw new Error(`Google Apps Script returned ${response.status}`);
  }

  return await response.text();
}


// 2. קבלת נתוני ישיבה לפי קוד מתרים
//
// כתובת לדוגמה:
// https://commitment-5wo2.onrender.com/yeshiva?fundraiser_code=123
//
// הקוד מועבר ל-Google Apps Script לקריאה בלבד.
app.all("/yeshiva", async (req, res) => {
  try {
    const fundraiserCode = getValue(req, "fundraiser_code");

    if (!fundraiserCode) {
      return res
        .status(200)
        .type("text/plain")
        .send("id_list_message=t-לא התקבל קוד מתרים.");
    }

    const text = await callGoogleAppsScript({
      action: "get_yeshiva",
      fundraiser_code: fundraiserCode
    });

    return res
      .status(200)
      .set("Content-Type", "text/plain; charset=utf-8")
      .send(text);

  } catch (error) {
    console.error("Yeshiva read error:", error);

    return res
      .status(200)
      .set("Content-Type", "text/plain; charset=utf-8")
      .send("id_list_message=t-אירעה תקלה בקריאת נתוני הישיבה.");
  }
});


// 3. בדיקת תשלום של בחור לפי קוד בחור
//
// כתובת לדוגמה:
// https://commitment-5wo2.onrender.com/student?student_code=123
//
// הנתיב הזה מיועד לקריאה בלבד ואינו מעדכן את Google Sheets.
app.all("/student", async (req, res) => {
  try {
    const studentCode = getValue(req, "student_code");

    if (!studentCode) {
      return res
        .status(200)
        .type("text/plain")
        .send("id_list_message=t-לא התקבל קוד בחור.");
    }

    const text = await callGoogleAppsScript({
      action: "check_student",
      student_code: studentCode
    });

    return res
      .status(200)
      .set("Content-Type", "text/plain; charset=utf-8")
      .send(text);

  } catch (error) {
    console.error("Student read error:", error);

    return res
      .status(200)
      .set("Content-Type", "text/plain; charset=utf-8")
      .send("id_list_message=t-אירעה תקלה בבדיקת התשלום.");
  }
});

// 3. בדיקת תשלום של כל הבחורים

app.all("/total", async (req, res) => {
  try {
    const text = await callGoogleAppsScript({
      action: "get_total"
    });

    return res
      .status(200)
      .set("Content-Type", "text/plain; charset=utf-8")
      .send(text);

  } catch (error) {
    console.error("Total read error:", error);

    return res
      .status(200)
      .set("Content-Type", "text/plain; charset=utf-8")
      .send("id_list_message=t-אירעה תקלה בקריאת הנתונים הכלליים.");
  }
});

// הגדרת בחור כחתן
app.all("/chatan", async (req, res) => {
  res.set("Content-Type", "text/plain; charset=utf-8");

  try {
    const studentCode = getValue(req, "student_code");

    if (!studentCode) {
      return res.send("id_list_message=t-לא התקבל קוד בחור.");
    }

    const url = new URL(GOOGLE_APPS_SCRIPT_URL);
    url.searchParams.set("chatan_code", studentCode);
    url.searchParams.set("chatan_confirm", getValue(req, "chatan_confirm"));
    url.searchParams.set("ApiPhone", getValue(req, "ApiPhone"));

    const googleResponse = await fetch(url);
    return res.send(await googleResponse.text());
  } catch (error) {
    console.error("Chatan error:", error);
    return res.send("id_list_message=t-אירעה תקלה בהגדרת החתן.");
  }
});

// פינג קל: מחזיר רק no
app.get('/ping', (req, res) => {
  res.type('text/plain').send('no');
});

app.listen(PORT, () => {
  console.log("Render server is running.");
});
