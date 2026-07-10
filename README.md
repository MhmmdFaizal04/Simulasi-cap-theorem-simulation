# CAP Theorem Simulation

> **Tugas Mata Kuliah: Scalable Systems**
> Simulasi interaktif CAP Theorem berbasis web — Consistency, Availability, Partition Tolerance pada sistem terdistribusi.

---

## Cara Menjalankan

```bash
cd cap-theorem-simulation
npm install
npm start
```

Buka browser: **http://localhost:3001**

---

## CAP Theorem

CAP Theorem (Brewer, 2000) menyatakan bahwa sistem terdistribusi hanya dapat menjamin **2 dari 3 properti** berikut secara bersamaan:

| Properti | Kode | Penjelasan |
|----------|------|-----------|
| **Consistency** | C | Setiap read mendapat data terbaru atau error. Semua node melihat data yang sama pada waktu yang sama. |
| **Availability** | A | Setiap request selalu mendapat response (tidak harus data terbaru). Tidak ada timeout atau error. |
| **Partition Tolerance** | P | Sistem tetap berjalan meski ada network partition (koneksi antar node terputus). |

> Pada sistem terdistribusi nyata, **partisi jaringan tidak bisa dihindari**. Oleh karena itu pilihan praktisnya hanya **CP** atau **AP**.

---

## Konsep yang Disimulasikan

### CP System — Consistency + Partition Tolerance

Sistem memilih konsistensi dan mengorbankan availability saat partisi.

```mermaid
sequenceDiagram
    participant C as Client
    participant L as Leader
    participant N as Other Nodes

    Note over C,N: Normal — 5 nodes online
    C->>L: WRITE stock=100
    L->>N: Replicate to node-2,3,4,5
    N-->>L: ACK (quorum=3 terpenuhi)
    L-->>C: SUCCESS

    Note over C,N: Partisi — node-4 dan node-5 terisolasi
    C->>L: WRITE stock=90
    L->>N: Replicate ke node-2 dan node-3 saja
    Note over L: Quorum=3, reachable=3 — OK
    L-->>C: SUCCESS

    Note over C,N: Partisi lebih parah — hanya 2 node tersisa
    C->>L: WRITE stock=80
    L-->>C: REJECTED — quorum tidak terpenuhi
    Note over C,N: CP memilih KONSISTENSI daripada AVAILABILITY
```

**Sistem nyata:** HBase, ZooKeeper, etcd, MongoDB (majority write), CockroachDB

---

### AP System — Availability + Partition Tolerance

Sistem selalu menerima request dan mengorbankan konsistensi saat partisi.

```mermaid
sequenceDiagram
    participant C1 as Client (main)
    participant N1 as node-1
    participant N4 as node-4 (partitioned)
    participant C2 as Client (node-4)

    Note over C1,C2: node-4 terpartisi
    C1->>N1: WRITE stock=90
    N1-->>C1: SUCCESS
    Note over N4: tidak menerima replikasi

    C2->>N4: WRITE stock=95
    N4-->>C2: SUCCESS (AP selalu terima)
    Note over N4: SPLIT BRAIN — data mulai diverge

    Note over C1,C2: Read semua node
    C1->>N1: READ stock
    N1-->>C1: 90
    C2->>N4: READ stock
    N4-->>C2: 95
    Note over C1,C2: DATA TIDAK KONSISTEN

    Note over C1,C2: Heal — Last Write Wins
    N4->>N1: Sync (LWW resolve conflict)
    Note over C1,C2: Eventual Consistency tercapai
```

**Sistem nyata:** Cassandra, DynamoDB, CouchDB, Riak, DNS

---

### Consistency Levels

Terinspirasi dari Cassandra — trade-off antara performa dan konsistensi yang bisa diatur:

| Level | Node Dibutuhkan | Trade-off |
|-------|----------------|-----------|
| ONE | 1 | Paling cepat, konsistensi paling rendah |
| TWO | 2 | Cepat, durabilitas lebih baik |
| QUORUM | n/2+1 = 3 | Seimbang — rekomendasi umum |
| ALL | 5 | Paling lambat, konsistensi tertinggi |

---

### Vector Clock

Melacak urutan kejadian (causality) dan mendeteksi konflik di sistem terdistribusi.

```mermaid
sequenceDiagram
    participant A as node-A
    participant B as node-B
    participant C as node-C

    Note over A: Clock = {A:0}
    A->>A: Write lokal (increment)
    Note over A: Clock = {A:1}

    A->>B: Kirim pesan
    Note over B: Merge clock A + increment
    Note over B: Clock = {A:1, B:1}

    C->>C: Write independen
    Note over C: Clock = {C:1}

    Note over B,C: Compare B{A:1,B:1} vs C{C:1}
    Note over B,C: Tidak ada relasi kausalitas = CONCURRENT = CONFLICT
```

---

### Network Partition Scenarios

| Skenario | Deskripsi |
|----------|-----------|
| Single Node Failure | Satu node terisolasi dari cluster |
| Split-Brain | Cluster terbagi 2 grup, masing-masing elect leader sendiri |
| Cascading Failure | Node gagal satu per satu — lihat titik di mana quorum hilang |
| Partial Partition | Hanya beberapa link yang putus, bukan isolasi penuh |

---

## Web Dashboard

Buka **http://localhost:3001** untuk mengakses dashboard interaktif.

```
+---------------------------------------------------------------------+
| CAP Theorem          [ CP Mode ] [ AP Mode ]            LIVE        |
+---------------------------------------------------------------------+
| C  Consistency  GUARANTEED  | A  Availability SACRIFICED | P ALWAYS |
+---------------------+------------------+------------------------+---+
|  CLUSTER TOPOLOGY   |   OPERATIONS     |   NODE DATA STATE        |
|                     |                  |                          |
|  node-1 (LEADER)    |  Write Key       |  node-1  online  LEADER  |
|   /   \             |  Read Key        |    stock = 100           |
|  n2    n3           |  [QUORUM]        |                          |
|  n4    n5           |  Partition/Heal  |  node-4  partitioned     |
|                     |  Scenarios       |    stock = 95  DIVERGED  |
|  (klik node untuk   |                  |                          |
|   partition/heal)   |  CP Demo         |  node-5  online          |
|                     |  AP Demo         |    stock = 100           |
+---------------------+------------------+--------------------------+
|  OPERATION LOG      |  LAST RESPONSE   |  VECTOR CLOCKS           |
|  WRITE stock=100    |  { success: true |  node-A: {A:2, B:1}      |
|  PARTITION node-4   |    version: ...  |  node-B: {A:2, B:3}      |
|  READ-ALL  DIVERGED |  }               |  node-C: {C:1}           |
+---------------------+------------------+--------------------------+
```

### Fitur Dashboard

| Fitur | Cara Pakai |
|-------|-----------|
| Switch mode | Tombol CP Mode / AP Mode di header |
| Partition node | Klik langsung node di diagram topology |
| Heal node | Klik node yang sudah partitioned (kuning) |
| Write data | Isi key + value, pilih Consistency Level, klik WRITE |
| Read data | Isi key, pilih node (opsional), klik READ |
| Bandingkan konsistensi | Klik READ ALL NODES — lihat apakah data CONSISTENT atau DIVERGED |
| Skenario otomatis | Tombol CP Demo, AP Demo, Split-Brain, Cascading Fail, Vector Clock |
| Real-time update | Dashboard update otomatis via SSE tanpa refresh halaman |

---

## Struktur Proyek

```
cap-theorem-simulation/
├── src/
│   ├── app.js                        # Express server + SSE broadcast + static serve
│   ├── core/
│   │   ├── Node.js                   # Simulasi satu node: data store, vector clock, status
│   │   └── Cluster.js                # Cluster: quorum write/read, replikasi, partition management
│   ├── simulations/
│   │   ├── CPSystem.js               # CP: quorum write, reject saat quorum gagal
│   │   ├── APSystem.js               # AP: always accept, eventual consistency
│   │   ├── ConsistencyLevels.js      # Tunable: ONE, TWO, QUORUM, ALL
│   │   ├── VectorClock.js            # Causality tracking dan conflict detection
│   │   └── NetworkPartition.js       # 4 skenario partisi jaringan
│   ├── routes/
│   │   ├── cpRoutes.js               # /api/cp/*
│   │   ├── apRoutes.js               # /api/ap/*
│   │   ├── consistencyRoutes.js      # /api/consistency/*
│   │   ├── vectorClockRoutes.js      # /api/vector-clock/*
│   │   ├── partitionRoutes.js        # /api/partition/*
│   │   └── statsRoutes.js            # /api/stats/*
│   └── public/
│       ├── index.html                # Web dashboard
│       ├── styles.css                # Dark theme UI
│       └── app.js                    # Frontend: SVG cluster viz, SSE listener, API calls
├── package.json
├── .env                              # PORT=3001
└── README.md
```

---

## API Endpoints

Base URL: `http://localhost:3001`

### CP System `/api/cp`

| Method | Endpoint | Body | Deskripsi |
|--------|----------|------|-----------|
| GET | `/api/cp` | — | Status cluster |
| GET | `/api/cp/demo` | — | Demo lengkap otomatis (9 langkah) |
| POST | `/api/cp/write` | `{ key, value }` | Write — butuh quorum |
| GET | `/api/cp/read/:key` | — | Read dari leader (strong consistency) |
| GET | `/api/cp/read-all/:key` | — | Read semua node, bandingkan nilai |
| POST | `/api/cp/partition/:nodeId` | — | Isolasi satu node |
| POST | `/api/cp/heal/:nodeId` | — | Pulihkan node + sync data |
| POST | `/api/cp/reset` | — | Reset ke state awal |

### AP System `/api/ap`

| Method | Endpoint | Body | Deskripsi |
|--------|----------|------|-----------|
| GET | `/api/ap/demo` | — | Demo lengkap (7 langkah termasuk divergence) |
| POST | `/api/ap/write` | `{ key, value, nodeId? }` | Write ke node tertentu atau sembarang |
| GET | `/api/ap/read/:key` | `?nodeId=node-1` | Read dari node mana saja |
| GET | `/api/ap/read-all/:key` | — | Tampilkan nilai dari semua node |
| POST | `/api/ap/split-brain` | `{ key, mainValue, partitionedNodeId, partitionedValue }` | Simulasi write konflik kedua sisi |
| POST | `/api/ap/heal/:nodeId` | — | Heal + resolve dengan Last-Write-Wins |

### Consistency Levels `/api/consistency`

| Method | Endpoint | Body | Deskripsi |
|--------|----------|------|-----------|
| POST | `/api/consistency/write` | `{ key, value, level }` | Write dengan level ONE/TWO/QUORUM/ALL |
| GET | `/api/consistency/read/:key` | `?level=QUORUM` | Read dengan level tertentu |
| POST | `/api/consistency/compare` | `{ key, value }` | Jalankan semua level dan bandingkan |

### Vector Clock `/api/vector-clock`

| Method | Endpoint | Body | Deskripsi |
|--------|----------|------|-----------|
| GET | `/api/vector-clock/demo` | — | Demo lengkap causality + conflict |
| POST | `/api/vector-clock/event` | `{ nodeId, description }` | Event lokal pada node |
| POST | `/api/vector-clock/send` | `{ fromNode, toNode, message }` | Kirim pesan — merge clock |
| POST | `/api/vector-clock/compare` | `{ clockA, clockB }` | Deteksi apakah concurrent/konflik |

### Network Partition `/api/partition`

| Method | Endpoint | Deskripsi |
|--------|----------|-----------|
| GET | `/api/partition/scenario/single-node` | Satu node terisolasi |
| GET | `/api/partition/scenario/split-brain` | Dua grup independen |
| GET | `/api/partition/scenario/cascading` | Kegagalan beruntun |
| GET | `/api/partition/scenario/partial` | Hanya beberapa link putus |
| POST | `/api/partition/heal` | Pulihkan semua partisi |

### Stats `/api/stats`

| Method | Endpoint | Deskripsi |
|--------|----------|-----------|
| GET | `/api/stats/comparison` | Perbandingan CP vs AP vs CA |
| POST | `/api/stats/reset-all` | Reset semua sistem |

---

## Demo Skenario

### Skenario 1: Quorum Write (CP)

```
Tujuan: Buktikan CP menolak write saat quorum tidak terpenuhi

1. Mode CP
2. Write key=stock value=100   -> SUCCESS (5/5 node online)
3. Partition node-4            -> quorum masih 3/5
4. Write value=90              -> SUCCESS (quorum terpenuhi)
5. Partition node-3            -> quorum 2/5 (broken!)
6. Write value=80              -> REJECTED (quorum tidak terpenuhi)
7. Heal node-3 dan node-4      -> cluster normal kembali
```

### Skenario 2: Split-Brain (AP)

```
Tujuan: Buktikan AP menyebabkan data diverge

1. Mode AP
2. Write key=leader value=node-1
3. Partition node-4 dan node-5 (grup B)
4. Write value=node-1-updated  -> main cluster (node-1,2,3)
5. Write key=leader value=node-4-elected nodeId=node-4 -> node-4 terima sendiri
6. READ ALL leader -> DIVERGED! node-1,2,3 punya nilai berbeda dari node-4
7. Heal node-4 -> LWW resolve conflict -> data konverge
```

### Skenario 3: Cascading Failure

```
Tujuan: Lihat titik kritis di mana quorum hilang

Klik tombol "Cascading Fail" di dashboard
-> node-5 offline  t+0s: quorum masih OK (4/5)
-> node-4 isolated t+1s: quorum masih OK (3/5)
-> node-3 offline  t+2s: quorum RUSAK (2/5)
-> Write attempt   t+3s: REJECTED
```

---

## Teknologi

| Teknologi | Fungsi |
|-----------|--------|
| Node.js + Express | REST API server |
| Server-Sent Events (SSE) | Real-time push ke browser saat ada perubahan cluster |
| SVG (canvas) | Visualisasi topology cluster yang di-render di browser |
| Vanilla JavaScript | Frontend tanpa framework |
| Morgan | HTTP request logging |

> Tidak memerlukan instalasi Redis, database, atau service eksternal apapun. Semua simulasi berjalan in-memory di Node.js.
