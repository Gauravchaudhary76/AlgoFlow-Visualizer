import { useState, useEffect, useRef, useCallback } from "react";
import Editor from "@monaco-editor/react";
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer } from 'recharts';
import jsPDF from "jspdf";
import html2canvas from "html2canvas";

const GROQ_API_KEY = import.meta.env.VITE_GROQ_API_KEY || import.meta.env.VITE_groqApi;
const GROQ_URL = "https://api.groq.com/openai/v1/chat/completions";

const SYSTEM_PROMPT = `You are an expert DSA tutor. Respond ONLY with a valid JSON object, no markdown, no backticks, nothing else.

JSON structure:
{
  "isValid": true,
  "visualType": "array", // ADD THIS: "array" or "linked-list"
  "language": "C++",
  "algorithmName": "name",
  "category": "Array/Sorting/Searching/etc",
  "isCorrect": true,
  "bugs": [],
  "correctedCode": "",
  "optimizationSuggestion": "Briefly explain how to make this code faster (e.g. O(n^2) to O(n))",
  "optimizedCode": "// Write optimized code here",
  "timeComplexity": "O(n)",
  "spaceComplexity": "O(1)",
  "explanation": "2-3 sentences",
  "howItWorks": ["step 1", "step 2"],
  "codeLines": [{"line": "code", "explain": "plain english"}],
  "defaultInput": [1,1,2,3,3,4],
  "steps": [
    {
      "arr": [],
      "highlight": [],
      "secondary": [],
      "done": [],
      "eliminated": [],
      "swap": [],
      "pointers": {"0": "i"},
      "vars": {"i": 0, "j": 1, "temp": "null"},
      "activeLine": 0,
      "msg": "beginner friendly message"
    }
  ]
}

Simulate every step on defaultInput. Keep msgs beginner-friendly.
If invalid/not DSA: isValid=false, steps=[].
Always suggest an optimized version in 'optimizedCode' if the input code is inefficient (e.g. suggest Merge Sort if input is Bubble Sort).`;

const DEMOS = {
  remove_dup: {
    label: "C++ Remove Duplicates",
    lang: "cpp",
    code: `// C++ - Remove Duplicates from Sorted Array
int removeDuplicates(vector<int>& nums) {
    int count = 1;
    for (int i = 1; i < nums.size(); i++) {
        if (nums[i] != nums[i-1]) {
            nums[count] = nums[i];
            count++;
        }
    }
    return count;
}`
  },
  bubble: {
    label: "C++ Bubble Sort",
    lang: "cpp",
    code: `// C++ - Bubble Sort
void bubbleSort(int arr[], int n) {
    for (int i = 0; i < n-1; i++) {
        for (int j = 0; j < n-i-1; j++) {
            if (arr[j] > arr[j+1]) {
                int temp = arr[j];
                arr[j] = arr[j+1];
                arr[j+1] = temp;
            }
        }
    }
}`
  },
  binary: {
    label: "Python Binary Search",
    lang: "python",
    code: `# Python - Binary Search
def binary_search(arr, target):
    left, right = 0, len(arr) - 1
    while left <= right:
        mid = (left + right) // 2
        if arr[mid] == target:
            return mid
        elif arr[mid] < target:
            left = mid + 1
        else:
            right = mid - 1
    return -1`
  },
  two_sum: {
    label: "JS Two Pointers",
    lang: "javascript",
    code: `// JavaScript - Two Pointers
function twoSum(arr, target) {
    let left = 0, right = arr.length - 1;
    while (left < right) {
        let sum = arr[left] + arr[right];
        if (sum === target) return [left, right];
        else if (sum < target) left++;
        else right--;
    }
    return [-1, -1];
}`
  },
  selection: {
    label: "Java Selection Sort",
    lang: "java",
    code: `// Java - Selection Sort
void selectionSort(int[] arr) {
    int n = arr.length;
    for (int i = 0; i < n-1; i++) {
        int minIdx = i;
        for (int j = i+1; j < n; j++) {
            if (arr[j] < arr[minIdx]) minIdx = j;
        }
        int temp = arr[minIdx];
        arr[minIdx] = arr[i];
        arr[i] = temp;
    }
}`
  }
};

const getColors = (isDark) => ({
  active:     isDark ? { bg: "rgba(59, 130, 246, 0.25)", border: "#3b82f6", text: "#93c5fd" } : { bg: "#dbeafe", border: "#3b82f6", text: "#1e40af" },
  secondary:  isDark ? { bg: "rgba(245, 158, 11, 0.25)", border: "#f59e0b", text: "#fcd34d" } : { bg: "#fef3c7", border: "#f59e0b", text: "#92400e" },
  done:       isDark ? { bg: "rgba(34, 197, 94, 0.25)", border: "#22c55e", text: "#86efac" } : { bg: "#dcfce7", border: "#22c55e", text: "#166534" },
  eliminated: isDark ? { bg: "#0f172a", border: "#334155", text: "#64748b" } : { bg: "#f1f5f9", border: "#cbd5e1", text: "#94a3b8" },
  swap:       isDark ? { bg: "rgba(139, 92, 246, 0.25)", border: "#8b5cf6", text: "#d8b4fe" } : { bg: "#ede9fe", border: "#8b5cf6", text: "#6b21a8" },
  idle:       isDark ? { bg: "#1e293b", border: "#334155", text: "#f8fafc" } : { bg: "#ffffff", border: "#e2e8f0", text: "#334155" },
});

function cellState(idx, step) {
  if (!step) return "idle";
  if (step.swap?.includes(idx)) return "swap";
  if (step.highlight?.includes(idx)) return "active";
  if (step.secondary?.includes(idx)) return "secondary";
  if (step.eliminated?.includes(idx)) return "eliminated";
  if (step.done?.includes(idx)) return "done";
  return "idle";
}

function ArrayViz({ step, type, isDark }) {
  if (!step?.arr) return null;
  const isLL = type === "linked-list";
  const colors = getColors(isDark);

  return (
    <div style={{ display: "flex", flexWrap: "wrap", gap: isLL ? 0 : 6, alignItems: "center", minHeight: 84, padding: "10px 0" }}>
      {step.arr.map((val, idx) => {
        const s = colors[cellState(idx, step)];
        const ptr = step.pointers?.[idx];
        return (
          <div key={idx} style={{ display: "flex", alignItems: "center" }}>
            <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 3 }}>
              <span style={{ fontSize: 9, fontWeight: 700, color: ptr ? "#3b82f6" : "transparent", minHeight: 12 }}>{ptr || "."}</span>
              <div style={{ 
                width: 42, height: 42, 
                borderRadius: isLL ? "50%" : 9,
                border: `2px solid ${s.border}`, 
                background: s.bg, color: s.text, 
                display: "flex", alignItems: "center", justifyContent: "center", 
                fontSize: 14, fontWeight: 700, transition: "all 0.3s" 
              }}>{val}</div>
              <span style={{ fontSize: 9, color: isDark ? "#64748b" : "#94a3b8" }}>[{idx}]</span>
            </div>
            
            {isLL && idx < step.arr.length - 1 && (
              <div style={{ fontSize: 20, color: isDark ? "#475569" : "#cbd5e1", padding: "0 4px", marginTop: 10 }}>→</div>
            )}
          </div>
        );
      })}
    </div>
  );
}

function CodePanel({ lines, activeLine }) {
  const ref = useRef(null);
  useEffect(() => { ref.current?.scrollIntoView({ behavior:"smooth", block:"nearest" }); }, [activeLine]);
  return (
    <div style={{ background:"#0d1117", borderRadius:10, overflow:"hidden", fontSize:12, fontFamily:"monospace" }}>
      <div style={{ padding:"7px 12px", background:"#161b22", borderBottom:"1px solid #30363d", display:"flex", gap:5 }}>
        {["#ff5f57","#febc2e","#28c840"].map(c => <div key={c} style={{ width:9, height:9, borderRadius:"50%", background:c }} />)}
        <span style={{ marginLeft:8, fontSize:10, color:"#8b949e" }}>algorithm</span>
      </div>
      <div style={{ padding:"6px 0", maxHeight:240, overflowY:"auto" }}>
        {(lines||[]).map((item, i) => (
          <div key={i} ref={i===activeLine?ref:null} style={{ padding:"3px 12px", background:i===activeLine?"rgba(59,130,246,0.18)":"transparent", borderLeft:`3px solid ${i===activeLine?"#3b82f6":"transparent"}`, display:"flex", gap:10, alignItems:"center", transition:"all 0.2s" }}>
            <span style={{ color:"#4b5563", fontSize:10, minWidth:16, textAlign:"right" }}>{i+1}</span>
            <span style={{ color:i===activeLine?"#e2e8f0":"#8b949e", flex:1, whiteSpace:"pre" }}>{item.line}</span>
            {i===activeLine && item.explain && <span style={{ fontSize:10, color:"#34d399", borderLeft:"1px solid #1f4a3a", paddingLeft:8, whiteSpace:"nowrap", maxWidth:160, overflow:"hidden", textOverflow:"ellipsis" }}>{"<- "}{item.explain}</span>}
          </div>
        ))}
      </div>
    </div>
  );
}

function Dots({ label }) {
  const [d, setD] = useState(".");
  useEffect(() => { const t = setInterval(() => setD(p => p.length>=3?".":p+"."), 400); return () => clearInterval(t); }, []);
  return <span style={{ color:"#94a3b8", fontSize:13 }}>{label}{d}</span>;
}

function VariablesTable({ vars, isDark }) {
  if (!vars || Object.keys(vars).length === 0) return null;
  return (
    <div style={{ marginTop: 12, background: isDark ? "#0f172a" : "#ffffff", border: `1px solid ${isDark ? "#334155" : "#e2e8f0"}`, borderRadius: 8, overflow: "hidden" }}>
      <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12 }}>
        <thead style={{ background: isDark ? "#1e293b" : "#f8fafc", borderBottom: `1px solid ${isDark ? "#334155" : "#e2e8f0"}` }}>
          <tr>
            <th style={{ padding: "6px 10px", textAlign: "left", color: isDark ? "#94a3b8" : "#64748b", fontWeight: 700 }}>Variable</th>
            <th style={{ padding: "6px 10px", textAlign: "left", color: isDark ? "#94a3b8" : "#64748b", fontWeight: 700 }}>Value</th>
          </tr>
        </thead>
        <tbody>
          {Object.entries(vars).map(([name, val]) => (
            <tr key={name} style={{ borderBottom: `1px solid ${isDark ? "#1e293b" : "#f1f5f9"}` }}>
              <td style={{ padding: "6px 10px", fontFamily: "monospace", color: "#f87171", fontWeight: 600 }}>{name}</td>
              <td style={{ padding: "6px 10px", fontFamily: "monospace", color: isDark ? "#f8fafc" : "#0f172a" }}>{String(val)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const getLanguage = (code) => {
  if (!code || !code.trim()) return "plaintext";

  const c = code.trim().toLowerCase();

  // 1. Explicit comment / header detection
  if (c.includes("// c++") || c.includes("/* c++") || c.includes("#include") || c.includes("vector<") || c.includes("std::") || c.includes("cout <<") || c.includes("int main(") || c.includes("nullptr") || c.includes("push_back")) {
    return "cpp";
  }

  if (c.includes("// java") || c.includes("/* java") || c.includes("public class") || c.includes("static void") || c.includes("system.out") || c.includes("int[]") || c.includes("string[]") || c.includes("boolean[]") || c.includes("arr.length")) {
    return "java";
  }

  if (c.includes("# python") || c.includes("def ") || c.includes("import ") || c.includes("print(") || c.includes("elif ") || c.includes("self.") || c.includes("in range(") || c.endsWith(":")) {
    return "python";
  }

  if (c.includes("// js") || c.includes("// javascript") || c.includes("const ") || c.includes("let ") || c.includes("function ") || c.includes("console.log") || c.includes("=>")) {
    return "javascript";
  }

  // 2. Java syntax heuristics (e.g. int[] arr, .length)
  if (c.includes("int[]") || c.includes(".length") || c.includes("boolean ")) {
    return "java";
  }

  // 3. C-style syntax heuristics (e.g. void bubbleSort(int arr[], int n), for (int i = 0; ...))
  if (c.includes("void ") || c.includes("int ") || c.includes("for (int ") || c.includes("for(int ") || c.includes("arr[]") || c.includes("nums[]")) {
    return "cpp";
  }

  return "cpp";
};

const generateChartData = () => {
  const data = [];
  for (let n = 1; n <= 20; n++) {
    data.push({
      name: n,
      "O(1)": 1,
      "O(log n)": Math.log2(n),
      "O(n)": n,
      "O(n log n)": n * Math.log2(n),
      "O(n²)": n * n,
    });
  }
  return data;
};

function ComplexityChart({ currentComplexity, isDark }) {
  const data = generateChartData();
  const activeKey = currentComplexity?.replace("^2", "²").replace(" ", "");

  return (
    <div style={{ 
      background: isDark ? "#1e293b" : "white", 
      border: `1px solid ${isDark ? "#334155" : "#e2e8f0"}`, 
      borderRadius: 14, 
      padding: 16, 
      marginTop: 16 
    }}>
      <div style={{ fontSize: 10, fontWeight: 700, color: isDark ? "#94a3b8" : "#64748b", letterSpacing: 1, textTransform: "uppercase", marginBottom: 16 }}>
        Time Complexity Growth (Big O)
      </div>
      <div style={{ width: '100%', height: 250 }}>
        <ResponsiveContainer>
          <LineChart data={data}>
            <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={isDark ? "#334155" : "#f1f5f9"} />
            <XAxis dataKey="name" hide />
            <YAxis hide />
            <Tooltip 
              contentStyle={{ 
                background: isDark ? "#0f172a" : "white", 
                border: `1px solid ${isDark ? "#334155" : "#e2e8f0"}`, 
                borderRadius: 8, 
                color: isDark ? "#f8fafc" : "#0f172a" 
              }} 
            />
            <Legend iconType="circle" wrapperStyle={{ fontSize: 10, paddingTop: 10 }} />
            <Line type="monotone" dataKey="O(1)" stroke="#94a3b8" strokeWidth={activeKey === "O(1)" ? 4 : 1} dot={false} />
            <Line type="monotone" dataKey="O(log n)" stroke="#10b981" strokeWidth={activeKey === "O(log n)" ? 4 : 1} dot={false} />
            <Line type="monotone" dataKey="O(n)" stroke="#3b82f6" strokeWidth={activeKey === "O(n)" ? 4 : 1} dot={false} />
            <Line type="monotone" dataKey="O(n log n)" stroke="#f59e0b" strokeWidth={activeKey === "O(n log n)" ? 4 : 1} dot={false} />
            <Line type="monotone" dataKey="O(n²)" stroke="#ef4444" strokeWidth={activeKey === "O(n²)" ? 4 : 1} dot={false} />
          </LineChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}

const SPEEDS = [1600, 900, 500, 220, 80];
const SLABELS = ["Slowest", "Slow", "Normal", "Fast", "Fastest"];

export default function DSAAnalyzer() {
  const [showOptimized, setShowOptimized] = useState(false);
  const [code, setCode] = useState(""); 
  const [activeDemo, setActiveDemo] = useState(null);
  const [phase, setPhase] = useState("idle");
  const [analysis, setAnalysis] = useState(null);
  const [error, setError] = useState("");
  const [stepIdx, setStepIdx] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(3);
  const timerRef = useRef(null);
  const [isDark, setIsDark] = useState(true);
  const [selectedLang, setSelectedLang] = useState("auto");
  const activeEffectiveLang = selectedLang === "auto" ? getLanguage(code) : selectedLang;

  const theme = {
    bg: isDark ? "#0f172a" : "#f8fafc",
    card: isDark ? "#1e293b" : "#ffffff",
    text: isDark ? "#f8fafc" : "#0f172a",
    subtext: isDark ? "#94a3b8" : "#64748b",
    border: isDark ? "#334155" : "#e2e8f0",
  };

  const B = { 
    padding: "8px 16px", 
    borderRadius: 8, 
    border: `1px solid ${theme.border}`, 
    background: isDark ? "#1e293b" : "white", 
    color: isDark ? "#f8fafc" : "#334155", 
    cursor: "pointer", 
    fontSize: 13, 
    fontWeight: 500, 
    fontFamily: "inherit", 
    transition: "all 0.15s" 
  };

  function loadDemo(key) {
    setShowOptimized(false);
    setCode(DEMOS[key].code);
    setActiveDemo(key);
    setSelectedLang(DEMOS[key].lang || "auto");
    setAnalysis(null);
    setPhase("idle");
    setError("");
    setPlaying(false);
    clearTimeout(timerRef.current);
  }

  const clearEditor = () => {
    setCode("");
    setActiveDemo(null);
    setSelectedLang("auto");
    setAnalysis(null);
    setPhase("idle");
    setError("");
  };

  const exportPDF = async () => {
    const element = document.getElementById("analysis-result");
    if (!element) return;
    
    const canvas = await html2canvas(element, { scale: 2 });
    const imgData = canvas.toDataURL("image/png");
    const pdf = new jsPDF("p", "mm", "a4");
    const pdfWidth = pdf.internal.pageSize.getWidth();
    const pdfHeight = (canvas.height * pdfWidth) / canvas.width;
    
    pdf.addImage(imgData, "PNG", 0, 0, pdfWidth, pdfHeight);
    pdf.save(`${analysis.algorithmName}_Analysis.pdf`);
  };

  async function analyze() {
    if (!code.trim()) return;
    if (!GROQ_API_KEY) {
      setError("Groq API key not found. Please set VITE_GROQ_API_KEY in your .env file.");
      setPhase("error");
      return;
    }
    setShowOptimized(false);
    setPhase("analyzing"); 
    setAnalysis(null); 
    setError(""); 
    setPlaying(false);
    clearTimeout(timerRef.current);
    try {
      const res = await fetch(GROQ_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json", "Authorization": "Bearer " + GROQ_API_KEY },
        body: JSON.stringify({
          model: "openai/gpt-oss-120b",
          temperature: 0.1,
          max_tokens: 4000,
          messages: [
            { role: "system", content: SYSTEM_PROMPT },
            { role: "user", content: "Analyze this code and return JSON:\n\n" + code }
          ]
        })
      });

      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        if (res.status === 401 || d?.error?.code === "invalid_api_key") {
          throw new Error("Invalid Groq API Key in .env. Please check your VITE_GROQ_API_KEY.");
        }
        throw new Error(d?.error?.message || ("Groq API error " + res.status));
      }

      const data = await res.json();
      const raw = data?.choices?.[0]?.message?.content || "";
      const clean = raw.replace(/```json|```/g, "").trim();
      const parsed = JSON.parse(clean);
      setAnalysis(parsed);
      setStepIdx(0);
      setPhase("done");
    } catch(e) {
      setError(e.message || "Failed to analyze. Check your code and try again.");
      setPhase("error");
    }
  }

  const steps = analysis?.steps || [];
  const cur = steps[stepIdx] || null;

  const tick = useCallback(() => {
    setStepIdx(p => {
      if (p >= steps.length - 1) { setPlaying(false); return p; }
      return p + 1;
    });
  }, [steps.length]);

  useEffect(() => {
    if (playing) { timerRef.current = setTimeout(tick, SPEEDS[speed-1]); }
    return () => clearTimeout(timerRef.current);
  }, [playing, stepIdx, speed, tick]);

  function handlePlay() {
    if (stepIdx >= steps.length - 1) { setStepIdx(0); setPlaying(true); return; }
    setPlaying(p => !p);
  }

  const pb = { 
    idle: { label: "Idle", bg: isDark ? "#1e293b" : "#f1f5f9", color: isDark ? "#94a3b8" : "#475569" }, 
    analyzing: { label: "Analyzing...", bg: isDark ? "rgba(59, 130, 246, 0.2)" : "#dbeafe", color: isDark ? "#93c5fd" : "#1e40af" }, 
    done: { label: "Ready", bg: isDark ? "rgba(34, 197, 94, 0.2)" : "#dcfce7", color: isDark ? "#86efac" : "#166534" }, 
    error: { label: "Error", bg: isDark ? "rgba(239, 68, 68, 0.2)" : "#fee2e2", color: isDark ? "#fca5a5" : "#991b1b" } 
  }[phase] || { label: "Idle", bg: isDark ? "#1e293b" : "#f1f5f9", color: isDark ? "#94a3b8" : "#475569" };

  const card = { 
    background: theme.card, 
    border: `1px solid ${theme.border}`, 
    borderRadius: 14, 
    overflow: "hidden", 
    marginBottom: 16 
  };

  const ch = { 
    padding: "10px 16px", 
    borderBottom: `1px solid ${theme.border}`, 
    background: isDark ? "#1e293b" : "#fafafa", 
    display: "flex", 
    alignItems: "center", 
    gap: 10, 
    flexWrap: "wrap"  
  };

  const lbl = { fontSize: 11, fontWeight: 700, color: theme.subtext, letterSpacing: 1, textTransform: "uppercase" };

  return (
    <div style={{
      fontFamily: "'IBM Plex Mono', monospace",
      background: theme.bg,
      color: theme.text,
      minHeight: "100vh",
      padding: "24px 16px",
      transition: "all 0.3s ease"
    }}>
      <div style={{ maxWidth: 960, margin: "0 auto" }}>

        {/* Header */}
        <div style={{ marginBottom: 20, display: "flex", alignItems: "flex-end", justifyContent: "space-between", flexWrap: "wrap", gap: 12 }}>
          <div>
            <div style={{ fontSize: 10, fontWeight: 700, color: "#7c3aed", letterSpacing: 2, textTransform: "uppercase", marginBottom: 5 }}>ALGOFLOW</div>
            <h1 style={{ fontSize: 24, fontWeight: 800, margin: 0, letterSpacing: -0.5, lineHeight: 1.1 }}>
              Smart Algorithm<br/><span style={{ color: "#7c3aed" }}>{"&"} Visualizer</span>
            </h1>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
            <span style={{ fontSize: 11, fontWeight: 600, padding: "3px 12px", borderRadius: 20, background: pb.bg, color: pb.color }}>{pb.label}</span>
            <button
              onClick={() => setIsDark(!isDark)}
              style={{ ...B, background: theme.card, color: theme.text, border: `1px solid ${theme.border}` }}
            >
              {isDark ? "☀️ Light Mode" : "🌙 Dark Mode"}
            </button>
          </div>
        </div>

        {/* Code input */}
        <div style={card}>
          <div style={{ ...ch, justifyContent: "space-between" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
              <span style={lbl}>Paste your code</span>
              <span style={{ fontSize: 11, color: theme.subtext }}>-- C++, Python, Java, JavaScript supported</span>
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
              <span style={{ fontSize: 10, color: theme.subtext, fontWeight: 700, textTransform: "uppercase" }}>Language:</span>
              <select
                value={selectedLang}
                onChange={(e) => setSelectedLang(e.target.value)}
                style={{
                  background: isDark ? "#0f172a" : "#f8fafc",
                  color: theme.text,
                  border: `1px solid ${theme.border}`,
                  borderRadius: 6,
                  padding: "3px 8px",
                  fontSize: 11,
                  fontFamily: "inherit",
                  fontWeight: 600,
                  cursor: "pointer",
                  outline: "none"
                }}
              >
                <option value="auto">Auto ({activeEffectiveLang.toUpperCase()})</option>
                <option value="cpp">C++</option>
                <option value="java">Java</option>
                <option value="python">Python</option>
                <option value="javascript">JavaScript</option>
              </select>
            </div>
          </div>
          <div style={{ padding: "10px 16px", borderBottom: `1px solid ${theme.border}`, display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
            <span style={{ fontSize: 10, color: theme.subtext, fontWeight: 700, textTransform: "uppercase", letterSpacing: 0.5, marginRight: 4 }}>Try a demo:</span>
            <button 
              onClick={clearEditor} 
              style={{ 
                padding: "4px 12px", 
                borderRadius: 20, 
                border: `1px solid ${activeDemo === null ? "#7c3aed" : theme.border}`, 
                background: activeDemo === null ? "rgba(124, 58, 237, 0.15)" : (isDark ? "#1e293b" : "white"), 
                color: activeDemo === null ? "#a78bfa" : theme.subtext, 
                cursor: "pointer", 
                fontSize: 11, 
                fontWeight: 700,
                transition: "all 0.15s" 
              }}
            >
              + New / Clear
            </button>
            {Object.entries(DEMOS).map(([key, d]) => (
              <button 
                key={key} 
                onClick={() => loadDemo(key)} 
                style={{ 
                  padding: "4px 12px", 
                  borderRadius: 20, 
                  border: `1px solid ${activeDemo === key ? "#3b82f6" : theme.border}`, 
                  background: activeDemo === key ? (isDark ? "rgba(59, 130, 246, 0.25)" : "#dbeafe") : (isDark ? "#1e293b" : "white"), 
                  color: activeDemo === key ? (isDark ? "#93c5fd" : "#1e40af") : theme.subtext, 
                  cursor: "pointer", 
                  fontSize: 11, 
                  fontFamily: "inherit", 
                  fontWeight: activeDemo === key ? 700 : 400, 
                  transition: "all 0.15s" 
                }}
              >
                {d.label}
              </button>
            ))}
          </div>
          <div style={{ height: "300px", borderTop: `1px solid ${theme.border}`, borderBottom: `1px solid ${theme.border}` }}>
            <Editor
              height="100%"
              language={activeEffectiveLang}
              theme={isDark ? "vs-dark" : "light"}
              value={code}
              onChange={(value) => setCode(value || "")}
              options={{
                fontSize: 14,
                minimap: { enabled: false },
                scrollBeyondLastLine: false,
                lineNumbers: "on",
                fontFamily: "'IBM Plex Mono', monospace",
                padding: { top: 10, bottom: 10 },
                automaticLayout: true,
              }}
            />
          </div>
          <div style={{ padding: "10px 16px", borderTop: `1px solid ${theme.border}`, display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
            <button 
              onClick={analyze} 
              disabled={phase === "analyzing" || !code.trim()} 
              style={{ 
                ...B, 
                background: phase === "analyzing" ? (isDark ? "#334155" : "#f1f5f9") : "#7c3aed", 
                color: phase === "analyzing" ? theme.subtext : "white", 
                border: "none", 
                padding: "10px 24px", 
                fontSize: 14, 
                fontWeight: 700 
              }}
            >
              {phase === "analyzing" ? <Dots label="Analyzing"/> : "Analyze + Visualize"}
            </button>
            {analysis && (
              <button 
                onClick={() => setShowOptimized(!showOptimized)} 
                style={{ 
                  ...B, 
                  background: "#7c3aed", 
                  color: "white", 
                  border: "none", 
                  padding: "10px 24px",
                  fontSize: 14,
                  fontWeight: 700,
                  marginLeft: 8 
                }}
              >
                {showOptimized ? "Hide Optimization" : "✨ Optimize My Code"}
              </button>
            )}
            {analysis && (
              <button 
                onClick={exportPDF} 
                style={{ ...B, background: "#10b981", color: "white", border: "none", padding: "10px 24px", fontSize: 14, fontWeight: 700, marginLeft: 8 }}
              >
                📥 Download PDF
              </button>
            )}
            {error && <span style={{ fontSize: 12, color: "#ef4444", flex: 1 }}>Error: {error}</span>}
          </div>
        </div>

        {/* Results */}
        {analysis && (
          <div id="analysis-result" style={{ background: isDark ? theme.bg : "#f8fafc", padding: "10px", borderRadius: 14 }}>
            {analysis.isValid === false ? (
              <div style={{ background: isDark ? "rgba(234, 88, 12, 0.15)" : "#fff7ed", border: `1px solid ${isDark ? "rgba(234, 88, 12, 0.3)" : "#fed7aa"}`, borderRadius: 10, padding: "12px 16px", marginBottom: 16 }}>
                <div style={{ fontSize: 13, fontWeight: 700, color: isDark ? "#fb923c" : "#9a3412", marginBottom: 3 }}>Invalid or non-DSA code</div>
                <div style={{ fontSize: 12, color: isDark ? "#fdba74" : "#c2410c" }}>Please paste a valid DSA algorithm.</div>
              </div>
            ) : (
              <>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(160px,1fr))", gap: 12, marginBottom: 16 }}>
                  {[
                    ["Algorithm", analysis.algorithmName, isDark ? "#f8fafc" : "#0f172a"],
                    ["Category", analysis.category, "#3b82f6"],
                    ["Time", analysis.timeComplexity, "#8b5cf6"],
                    ["Space", analysis.spaceComplexity, "#06b6d4"]
                  ].map(([l, v, c]) => (
                    <div key={l} style={{ background: theme.card, border: `1px solid ${theme.border}`, borderRadius: 10, padding: "12px 14px" }}>
                      <div style={{ fontSize: 10, color: theme.subtext, fontWeight: 700, letterSpacing: 1, textTransform: "uppercase", marginBottom: 5 }}>{l}</div>
                      <div style={{ fontSize: 15, fontWeight: 800, color: c }}>{v}</div>
                    </div>
                  ))}
                </div>

                <div style={{ 
                  background: isDark 
                    ? (analysis.isCorrect ? "rgba(34, 197, 94, 0.15)" : "rgba(239, 68, 68, 0.15)") 
                    : (analysis.isCorrect ? "#f0fdf4" : "#fff7ed"), 
                  border: `1px solid ${isDark 
                    ? (analysis.isCorrect ? "rgba(34, 197, 94, 0.3)" : "rgba(239, 68, 68, 0.3)") 
                    : (analysis.isCorrect ? "#86efac" : "#fed7aa")}`, 
                  borderRadius: 10, 
                  padding: "12px 16px", 
                  marginBottom: 16 
                }}>
                  <div style={{ 
                    fontSize: 13, 
                    fontWeight: 700, 
                    color: isDark 
                      ? (analysis.isCorrect ? "#4ade80" : "#f87171") 
                      : (analysis.isCorrect ? "#15803d" : "#9a3412"), 
                    marginBottom: 3 
                  }}>
                    {analysis.isCorrect ? "Code is correct!" : "Issues found in your code"}
                  </div>
                  <div style={{ 
                    fontSize: 12, 
                    color: isDark 
                      ? (analysis.isCorrect ? "#86efac" : "#fca5a5") 
                      : (analysis.isCorrect ? "#166534" : "#c2410c"), 
                    lineHeight: 1.6 
                  }}>
                    {analysis.isCorrect ? analysis.explanation : (analysis.bugs || []).join(" | ")}
                  </div>
                </div>

                {!analysis.isCorrect && analysis.correctedCode && (
                  <div style={card}>
                    <div style={ch}><span style={lbl}>Corrected Code</span></div>
                    <pre style={{ 
                      margin: 0, 
                      padding: "14px 16px", 
                      fontFamily: "monospace", 
                      fontSize: 12, 
                      color: theme.text, 
                      lineHeight: 1.7, 
                      overflowX: "auto", 
                      background: isDark ? "#0f172a" : "#fafafa" 
                    }}>
                      {analysis.correctedCode}
                    </pre>
                  </div>
                )}

                {showOptimized && analysis.optimizedCode && (
                  <div style={{ ...card, border: `2px solid ${isDark ? "#8b5cf6" : "#7c3aed"}` }}>
                    <div style={{ ...ch, background: isDark ? "rgba(124, 58, 237, 0.2)" : "#f5f3ff" }}>
                      <span style={{ ...lbl, color: isDark ? "#c4b5fd" : "#7c3aed" }}>AI Optimization Suggestion</span>
                    </div>
                    <div style={{ padding: "14px 16px" }}>
                      <p style={{ fontSize: 13, color: isDark ? "#d8b4fe" : "#5b21b6", marginBottom: 12, fontWeight: 600 }}>
                        💡 {analysis.optimizationSuggestion || "Here is a more efficient way to solve this:"}
                      </p>
                      <pre style={{ 
                        margin: 0, 
                        padding: "14px 16px", 
                        fontFamily: "monospace", 
                        fontSize: 12, 
                        color: theme.text, 
                        lineHeight: 1.7, 
                        overflowX: "auto", 
                        background: isDark ? "#0f172a" : "#f8fafc", 
                        borderRadius: 8, 
                        border: `1px solid ${theme.border}` 
                      }}>
                        {analysis.optimizedCode}
                      </pre>
                    </div>
                  </div>
                )}

                {analysis.howItWorks?.length > 0 && (
                  <div style={card}>
                    <div style={ch}><span style={lbl}>How it works</span></div>
                    <div style={{ padding: "14px 16px", display: "flex", flexDirection: "column", gap: 10 }}>
                      {analysis.howItWorks.map((s, i) => (
                        <div key={i} style={{ display: "flex", gap: 10, alignItems: "flex-start" }}>
                          <div style={{ 
                            width: 20, 
                            height: 20, 
                            borderRadius: "50%", 
                            background: isDark ? "rgba(59, 130, 246, 0.25)" : "#dbeafe", 
                            color: isDark ? "#93c5fd" : "#1e40af", 
                            fontSize: 10, 
                            fontWeight: 800, 
                            display: "flex", 
                            alignItems: "center", 
                            justifyContent: "center", 
                            flexShrink: 0 
                          }}>
                            {i + 1}
                          </div>
                          <span style={{ fontSize: 12, color: isDark ? "#e2e8f0" : "#374151", lineHeight: 1.6 }}>{s}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {steps.length > 0 && (
                  <div style={card}>
                    <div style={{ padding: "10px 16px", background: "#0d1117", display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                      <span style={{ fontSize: 11, fontWeight: 700, color: "#58a6ff", letterSpacing: 1, textTransform: "uppercase" }}>Live Visualization</span>
                      <span style={{ fontSize: 11, color: "#6e7681" }}>Step {stepIdx + 1} of {steps.length}</span>
                    </div>
                    <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 0 }}>
                      <div style={{ padding: 16, borderRight: `1px solid ${theme.border}` }}>
                        <div style={{ fontSize: 10, fontWeight: 700, color: theme.subtext, letterSpacing: 1, textTransform: "uppercase", marginBottom: 8 }}>Array state</div>
                        <ArrayViz step={cur} type={analysis?.visualType} isDark={isDark} />
                        
                        <div style={{ fontSize: 10, fontWeight: 700, color: theme.subtext, letterSpacing: 1, textTransform: "uppercase", marginTop: 16 }}>Variable Tracker (Dry Run)</div>
                        <VariablesTable vars={cur?.vars} isDark={isDark} />
                        
                        <ComplexityChart currentComplexity={analysis?.timeComplexity} isDark={isDark} />
                        
                        <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 10, paddingTop: 10, borderTop: `1px solid ${theme.border}` }}>
                          {[
                            ["active", isDark ? "rgba(59, 130, 246, 0.25)" : "#dbeafe", "#3b82f6"],
                            ["comparing", isDark ? "rgba(245, 158, 11, 0.25)" : "#fef3c7", "#f59e0b"],
                            ["done", isDark ? "rgba(34, 197, 94, 0.25)" : "#dcfce7", "#22c55e"],
                            ["swapping", isDark ? "rgba(139, 92, 246, 0.25)" : "#ede9fe", "#8b5cf6"],
                            ["skipped", isDark ? "#0f172a" : "#f1f5f9", isDark ? "#334155" : "#cbd5e1"]
                          ].map(([l, bg, bd]) => (
                            <div key={l} style={{ display: "flex", alignItems: "center", gap: 4 }}>
                              <div style={{ width: 11, height: 11, borderRadius: 3, background: bg, border: `1.5px solid ${bd}` }} />
                              <span style={{ fontSize: 10, color: theme.subtext }}>{l}</span>
                            </div>
                          ))}
                        </div>

                        {cur?.pointers && Object.keys(cur.pointers).length > 0 && (
                          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, marginTop: 12 }}>
                            {Object.entries(cur.pointers).map(([idx, lblText]) => (
                              <div key={lblText} style={{ background: isDark ? "#0f172a" : "#f8fafc", border: `1px solid ${theme.border}`, borderRadius: 7, padding: "7px 10px" }}>
                                <div style={{ fontSize: 9, color: theme.subtext, textTransform: "uppercase" }}>{lblText}</div>
                                <div style={{ fontSize: 15, fontWeight: 800, fontFamily: "monospace", color: theme.text }}>idx={idx}</div>
                              </div>
                            ))}
                          </div>
                        )}

                        <div style={{ 
                          marginTop: 12, 
                          background: isDark ? "rgba(14, 165, 233, 0.12)" : "#f0f9ff", 
                          border: `1px solid ${isDark ? "rgba(14, 165, 233, 0.3)" : "#bae6fd"}`, 
                          borderRadius: 9, 
                          padding: "10px 12px" 
                        }}>
                          <div style={{ fontSize: 10, fontWeight: 700, color: isDark ? "#38bdf8" : "#0369a1", marginBottom: 3, textTransform: "uppercase" }}>What is happening</div>
                          <p style={{ margin: 0, fontSize: 12, color: isDark ? "#e0f2fe" : "#0c4a6e", lineHeight: 1.6 }}>{cur?.msg || "--"}</p>
                        </div>
                      </div>

                      <div style={{ padding: 16 }}>
                        <div style={{ fontSize: 10, fontWeight: 700, color: theme.subtext, letterSpacing: 1, textTransform: "uppercase", marginBottom: 8 }}>Code (active line)</div>
                        <CodePanel lines={analysis.codeLines} activeLine={cur?.activeLine ?? -1} />
                      </div>
                    </div>

                    <div style={{ 
                      padding: "12px 16px", 
                      borderTop: `1px solid ${theme.border}`, 
                      display: "flex", 
                      gap: 8, 
                      alignItems: "center", 
                      flexWrap: "wrap", 
                      background: isDark ? "#1e293b" : "#fafafa" 
                    }}>
                      <button 
                        onClick={handlePlay} 
                        style={{ 
                          ...B, 
                          background: playing 
                            ? (isDark ? "rgba(239, 68, 68, 0.2)" : "#fef2f2") 
                            : (isDark ? "rgba(34, 197, 94, 0.2)" : "#f0fdf4"), 
                          color: playing 
                            ? (isDark ? "#fca5a5" : "#dc2626") 
                            : (isDark ? "#86efac" : "#16a34a"), 
                          border: `1px solid ${playing 
                            ? (isDark ? "rgba(239, 68, 68, 0.4)" : "#fca5a5") 
                            : (isDark ? "rgba(34, 197, 94, 0.4)" : "#86efac")}`, 
                          minWidth: 84 
                        }}
                      >
                        {playing ? "Pause" : "Play"}
                      </button>
                      <button onClick={() => { setPlaying(false); clearTimeout(timerRef.current); if(stepIdx < steps.length - 1) setStepIdx(s => s + 1); }} disabled={stepIdx >= steps.length - 1} style={B}>Step +</button>
                      <button onClick={() => { setPlaying(false); clearTimeout(timerRef.current); if(stepIdx > 0) setStepIdx(s => s - 1); }} disabled={stepIdx === 0} style={B}>Step -</button>
                      <button onClick={() => { setPlaying(false); clearTimeout(timerRef.current); setStepIdx(0); }} style={B}>Reset</button>
                      <div style={{ flex: 1, height: 4, background: isDark ? "#334155" : "#e2e8f0", borderRadius: 2, overflow: "hidden", minWidth: 60 }}>
                        <div style={{ height: "100%", background: "#3b82f6", width: `${steps.length ? ((stepIdx + 1) / steps.length) * 100 : 0}%`, transition: "width 0.3s", borderRadius: 2 }} />
                      </div>
                      <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                        <span style={{ fontSize: 11, color: theme.subtext }}>Speed</span>
                        <input type="range" min="1" max="5" step="1" value={speed} onChange={e => setSpeed(+e.target.value)} style={{ width: 60, accentColor: "#7c3aed" }} />
                        <span style={{ fontSize: 11, color: theme.subtext, minWidth: 52 }}>{SLABELS[speed - 1]}</span>
                      </div>
                    </div>
                  </div>
                )}

                {analysis.codeLines?.length > 0 && (
                  <div style={card}>
                    <div style={ch}><span style={lbl}>Line-by-line explanation</span></div>
                    {analysis.codeLines.map((item, i) => (
                      <div key={i} style={{ 
                        display: "flex", 
                        gap: 14, 
                        padding: "9px 16px", 
                        borderBottom: i < analysis.codeLines.length - 1 ? `1px solid ${theme.border}` : "none", 
                        alignItems: "flex-start" 
                      }}>
                        <span style={{ 
                          width: 20, 
                          height: 20, 
                          borderRadius: 6, 
                          background: isDark ? "#0f172a" : "#f1f5f9", 
                          display: "flex", 
                          alignItems: "center", 
                          justifyContent: "center", 
                          fontSize: 10, 
                          color: theme.subtext, 
                          fontWeight: 700, 
                          flexShrink: 0 
                        }}>
                          {i + 1}
                        </span>
                        <code style={{ 
                          fontSize: 11, 
                          color: isDark ? "#93c5fd" : "#1e293b", 
                          background: isDark ? "#0f172a" : "#f8fafc", 
                          border: `1px solid ${isDark ? "#334155" : "transparent"}`,
                          padding: "2px 7px", 
                          borderRadius: 4, 
                          flex: "0 0 auto", 
                          maxWidth: 240, 
                          fontFamily: "monospace", 
                          whiteSpace: "pre-wrap", 
                          wordBreak: "break-all" 
                        }}>
                          {item.line}
                        </code>
                        <span style={{ fontSize: 12, color: theme.subtext, lineHeight: 1.5 }}>{item.explain}</span>
                      </div>
                    ))}
                  </div>
                )}
              </>
            )}
          </div>
        )}

        {phase === "idle" && !analysis && (
          <div style={{ textAlign: "center", padding: "44px 20px", color: theme.subtext }}>
            <div style={{ fontSize: 36, marginBottom: 12, fontFamily: "monospace" }}>{"</>"}</div>
            <div style={{ fontSize: 15, fontWeight: 600, color: theme.text, marginBottom: 6 }}>Paste any DSA code above</div>
            <div style={{ fontSize: 12, color: theme.subtext }}>Try one of the demo buttons, or paste your own algorithm. Groq will check for bugs, explain it, and animate it step by step.</div>
          </div>
        )}

        {/* Footer */}
        <div style={{ marginTop: 40, paddingTop: 20, borderTop: `1px solid ${theme.border}`, textAlign: "center" }}>
          <p style={{ fontSize: 12, color: theme.subtext }}>
            Developed by <span style={{ fontWeight: 700, color: theme.text }}>Gaurav Chaudhary</span>
          </p>
        </div>

      </div>
    </div>
  );
}