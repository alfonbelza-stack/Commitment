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
    
    const creditCardCode = getValue(
      req,
      "CreditCard_CODE"
    );

    const url = new URL(GOOGLE_APPS_SCRIPT_URL);

    url.searchParams.set("fundraiser_code", fundraiserCode);
    url.searchParams.set("donor_code", donorCode);
    url.searchParams.set("amount", amount);
    url.searchParams.set("payment_type", paymentType);
    url.searchParams.set("CreditCard_CODE", creditCardCode);
    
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

app.listen(PORT, () => {
  console.log("Render server is running.");
});
