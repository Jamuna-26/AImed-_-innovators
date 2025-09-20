// App.js
import React, { useState } from "react";
import {
  StyleSheet,
  Text,
  View,
  TextInput,
  Button,
  ScrollView,
} from "react-native";
import * as Speech from "expo-speech";

// Hugging Face token (keep it private)
const HF_API_KEY = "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";

// Function to call Hugging Face model
async function hfGenerate(prompt, model = "google/flan-t5-small", max_tokens = 120) {
  try {
    const res = await fetch(`https://api-inference.huggingface.co/models/${model}`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${HF_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        inputs: prompt,
        parameters: { max_new_tokens: max_tokens, temperature: 0.2 },
      }),
    });
    const j = await res.json();
    if (Array.isArray(j) && j[0] && j[0].generated_text) return j[0].generated_text;
    if (j.generated_text) return j.generated_text;
    if (j.error) throw new Error(j.error);
    return JSON.stringify(j);
  } catch (err) {
    console.log("HF API error:", err.message);
    throw err;
  }
}

// Local fallback rules
const LOCAL_MED_DB = {
  paracetamol: { safe_mg: 1000, notes: "Analgesic; avoid high doses for liver." },
  aspirin: { safe_mg: 325, notes: "May increase bleeding risk." },
  ibuprofen: { safe_mg: 400, notes: "NSAID; may irritate stomach." },
  vitamin c: { safe_mg: 1000, notes: "High doses may cause diarrhea." },
};

function localExtractMedicines(text) {
  const out = [];
  const lower = text.toLowerCase();
  Object.keys(LOCAL_MED_DB).forEach((drug) => {
    if (lower.includes(drug)) {
      const re = new RegExp(`${drug}[^\\n\\,\\.]*?(\\d+\\s*mg)?`, "i");
      const m = lower.match(re);
      const dose = m && m[1] ? m[1].replace(/\s+/g, "") : null;
      out.push({ name: drug, dosage: dose });
    }
  });
  return out;
}

function localInteractionCheck(meds) {
  const names = meds.map((m) => m.name.toLowerCase());
  const messages = [];
  if (names.includes("aspirin") && names.includes("ibuprofen")) {
    messages.push("Aspirin + Ibuprofen may increase bleeding risk.");
  }
  if (names.includes("paracetamol")) {
    const par = meds.find((x) => x.name.toLowerCase().includes("paracetamol"));
    if (par && par.dosage) {
      const mg = parseInt((par.dosage.match(/\d+/) || ["0"])[0], 10);
      if (mg >= 1000) messages.push("⚠️ Paracetamol high dose — risk of overdose.");
    }
  }
  return messages;
}

export default function App() {
  const [prescription, setPrescription] = useState("");
  const [analysisText, setAnalysisText] = useState("");
  const [lang, setLang] = useState("en");

  // Simulated IoT vitals
  const vitals = {
    heartRate: 96,
    bp: "150/95",
    spo2: 89,
  };

  const speak = (txt) => {
    let code = "en-US";
    if (lang === "ta") code = "ta-IN";
    if (lang === "ml") code = "ml-IN";
    Speech.speak(txt, { language: code });
  };

  const analyze = async () => {
    setAnalysisText("Analyzing...");
    let meds = [];

    // 1️⃣ Try HF extraction
    try {
      if (!HF_API_KEY) throw new Error("HF token missing");
      const extractPrompt =
        "Extract medicine names and dosages from this text. Output like 'Paracetamol: 500mg, Ibuprofen: 400mg'.\n\nText:\n" +
        prescription;
      const extractOut = await hfGenerate(extractPrompt);
      const parsed = [];
      const cleaned = (extractOut || "").replace(/\n/g, ",").split(",");
      cleaned.forEach((chunk) => {
        const c = chunk.trim();
        if (!c) return;
        const parts = c.split(":");
        if (parts.length >= 2) parsed.push({ name: parts[0].trim().toLowerCase(), dosage: parts[1].trim() });
      });
      meds = parsed.length > 0 ? parsed : localExtractMedicines(prescription);
    } catch (err) {
      console.log("HF extraction failed, using local fallback");
      meds = localExtractMedicines(prescription);
    }

    // 2️⃣ Check interactions / side effects
    let interactionMessages = [];
    try {
      const namesList = meds.map((m) => m.name).join(", ");
      const hfPrompt =
        "Given these medicines: " +
        namesList +
        ". List possible interactions or side effects. If none, reply 'No major issues.'";
      const hfRes = await hfGenerate(hfPrompt);
      if (hfRes) interactionMessages.push(hfRes.trim());
      else interactionMessages = localInteractionCheck(meds);
    } catch {
      interactionMessages = localInteractionCheck(meds);
    }

    // 3️⃣ Compose output
    let out = `🧾 Extracted medicines:\n`;
    out += meds.length > 0
      ? meds.map((m) => `• ${m.name}${m.dosage ? " (" + m.dosage + ")" : ""}`).join("\n")
      : "• None detected\n";

    out += `\n\n📟 IoT Vitals (simulated):\n• HR: ${vitals.heartRate} bpm\n• BP: ${vitals.bp}\n• SpO₂: ${vitals.spo2}%\n`;
    if (vitals.heartRate > 100) out += "\n⚠️ High heart rate detected.";
    if (vitals.spo2 < 92) out += "\n⚠️ Low oxygen saturation detected.";

    out += `\n\n Interactions / Side effects:\n`;
    if (interactionMessages.length > 0) out += interactionMessages.map((m) => `• ${m}`).join("\n");
    else out += "• No major issues detected.";

    setAnalysisText(out);
    speak(out);
  };

  const loadSample1 = () => setPrescription("Paracetamol 1000mg twice daily\nIbuprofen 400mg as needed");
  const loadSample2 = () => setPrescription("Aspirin 75mg once daily\nIbuprofen 400mg twice daily");

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Text style={styles.title}>🩺 AI Prescription Verifier</Text>

      <Text style={styles.label}>Paste prescription text:</Text>
      <TextInput
        style={styles.input}
        placeholder="e.g., Paracetamol 500mg twice daily"
        multiline
        value={prescription}
        onChangeText={setPrescription}
      />

      <Button title="Analyze Prescription" onPress={analyze} />

      <View style={{ flexDirection: "row", justifyContent: "space-around", width: "100%", marginTop: 8 }}>
        <Button title="Sample 1" onPress={loadSample1} />
        <Button title="Sample 2" onPress={loadSample2} />
      </View>

      <Text style={styles.sub}>Voice Language:</Text>
      <View style={{ flexDirection: "row", justifyContent: "space-around", width: "100%" }}>
        <Button title="English" onPress={() => setLang("en")} />
        <Button title="தமிழ்" onPress={() => setLang("ta")} />
        <Button title="മലയാളം" onPress={() => setLang("ml")} />
      </View>

      <Text style={styles.result}>{analysisText}</Text>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: 18, alignItems: "center", backgroundColor: "#f7fbff" },
  title: { fontSize: 20, fontWeight: "700", marginVertical: 12 },
  label: { alignSelf: "flex-start", fontWeight: "600", marginLeft: 6 },
  input: {
    width: "100%",
    minHeight: 90,
    borderWidth: 1,
    borderColor: "#ccc",
    borderRadius: 8,
    padding: 10,
    backgroundColor: "#fff",
    marginTop: 6,
  },
  sub: { marginTop: 10, fontWeight: "600" },
  result: {
    width: "100%",
    marginTop: 12,
    padding: 12,
    borderRadius: 8,
    backgroundColor: "#eef6ff",
    minHeight: 120,
  },
});

