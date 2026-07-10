require("dotenv").config();
const express = require("express");
const cors    = require("cors");
const morgan  = require("morgan");
const path    = require("path");

const app = express();
app.use(cors());
app.use(express.json());
app.use(morgan("[:date[clf]] :method :url :status :response-time ms"));
app.use(express.static(path.join(__dirname, "public")));

// SSE broadcast
const sseClients = new Set();
function broadcastState(event, data) {
  const msg = "event: " + event + "\ndata: " + JSON.stringify(data) + "\n\n";
  for (const res of sseClients) { try { res.write(msg); } catch(_){ sseClients.delete(res); } }
}

app.get("/api/events", (req, res) => {
  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("Connection", "keep-alive");
  res.flushHeaders();
  sseClients.add(res);
  const cp = require("./simulations/CPSystem");
  const ap = require("./simulations/APSystem");
  res.write("event: init\ndata: " + JSON.stringify({ cp: cp.cluster.snapshot(), ap: ap.cluster.snapshot(), ts: Date.now() }) + "\n\n");
  req.on("close", () => sseClients.delete(res));
});

app.use((req, res, next) => {
  if (!["POST","PUT","DELETE"].includes(req.method)) return next();
  const orig = res.json.bind(res);
  res.json = (body) => {
    orig(body);
    try {
      const cp = require("./simulations/CPSystem");
      const ap = require("./simulations/APSystem");
      broadcastState("update", { cp: cp.cluster.snapshot(), ap: ap.cluster.snapshot(), ts: Date.now() });
    } catch(_){}
  };
  next();
});

app.get("/", (req, res) => res.sendFile(path.join(__dirname, "public", "index.html")));
app.use("/api/cp",           require("./routes/cpRoutes"));
app.use("/api/ap",           require("./routes/apRoutes"));
app.use("/api/consistency",  require("./routes/consistencyRoutes"));
app.use("/api/vector-clock", require("./routes/vectorClockRoutes"));
app.use("/api/partition",    require("./routes/partitionRoutes"));
app.use("/api/stats",        require("./routes/statsRoutes"));

app.use((req, res) => res.status(404).json({ error: "Not found", path: req.path }));
app.use((err, req, res, next) => { console.error(err.stack); res.status(500).json({ error: err.message }); });

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log("\n  CAP Theorem Simulation  ->  http://localhost:" + PORT);
  console.log("  Open in browser: http://localhost:" + PORT + "\n");
});
module.exports = app;
