# ชุดทดสอบความสอดคล้อง N-01–N-29

แปลงกรณีทดสอบที่เสนอเพิ่ม N-01–N-29 ในเมทริกซ์การสอบทานย้อนกลับ (ชีต "กรณีทดสอบ" และ "ช่องว่าง")
เป็นสคริปต์ที่รันได้ แต่ละกรณีมีข้อกำหนดที่ครอบคลุม ระดับ (SHALL/SHOULD) ผลที่คาดหวัง และเกณฑ์ผ่านที่ตรวจด้วยโค้ด
ใช้สคริปต์ชุดเดียวกันกับทั้งสามระบบ โดยเปลี่ยนเป้าหมายด้วย `--target` และ `BASE_URL`

## วิธีรัน

```bash
# ต้นแบบ (เปิด server ให้เองถ้ายังไม่เปิด) + T-01–T-12, S-01–S-05
bash conformance.sh --label before

# GS1 Resolver CE v3.0 (ต้องโหลดข้อมูลชุดเดียวกันก่อน: node scripts/export-ce.js --upload http://localhost:8080 --token secret)
BASE_URL=http://localhost:8080 bash conformance.sh --target ce --label ce-v3

# ระบบปัจจุบันของ GS1 Thailand: ไม่มีค่าเริ่มต้นของ BASE_URL และ GTIN โดยตั้งใจ
BASE_URL=https://<host>/<prefix> GTIN=<GTIN-14 ที่ได้รับอนุญาต> LOT=<lot> GCP_LENGTH=<จำนวนหลักเลขบริษัท> \
  bash conformance.sh --target gs1th --label baseline

# รันบางกรณี / ไม่รวม T และ S
bash conformance.sh --only N-05,N-12 --no-ts
```

เทียบหลายรอบในตารางเดียว (เช่น ก่อนแก้ / หลังแก้ / CE):

```bash
node tests/conformance/compare.js results/conformance-poc-before-*.json results/conformance-poc-after-*.json \
  results/conformance-ce-*.json --out results/conformance-compare.md
```

ผลบันทึกที่ `results/conformance-<target>-<label>-<เวลา>.json` (ข้อมูลดิบ) และ `.md` (ตารางพร้อมใส่บทที่ 5)
ผลแต่ละกรณีเป็น ผ่าน / ไม่ผ่าน / ข้าม โดย "ข้าม" มีเหตุผลกำกับเสมอ (เช่น N-27 ต้องมี https, N-15/N-16 ต้องมี API นำเข้า)

## ค่าที่ตั้งได้ (ตัวแปรสภาพแวดล้อม)

| ตัวแปร | ความหมาย | poc / ce |
|---|---|---|
| BASE_URL | ราก resolver รวม path prefix | http://localhost:8080 |
| GTIN, LOT | GTIN-14 และรุ่นการผลิตที่มีลิงก์ | 08859999000018, LOT01 |
| GCP_LENGTH | จำนวนหลักของเลขประจำตัวบริษัท ใช้สร้าง EPC binary (N-05) | 7 |
| IDENTIFIERS | ตัวระบุที่ใช้ตรวจ schema และกฎลิงก์ปริยาย (N-07, N-14) | 5 ตัวใน data/linksets.json |
| INGEST, INGEST_TOKEN, INGEST_GTIN | API นำเข้า (poc / ce) โทเค็น และ GTIN ทดลอง | poc: demo-secret / ce: secret, 08859999000032 |
| GLN, GTIN8, GTIN12, SERIAL, GTIN_OUTRANGE | ค่าทดสอบอื่น | 8859999000001, 95012346, 012345678905, 12345, 09506000134352 |

## ที่มาของเครื่องมือตรวจ

- `schemas/linkset-schema.json` และ `schemas/description-file-schema.json` คัดลอกจาก
  https://ref.gs1.org/standards/resolver/linkset-schema และ …/description-file-schema เมื่อ 4 ธ.ค. 2026
  (SHA-256 ของ JSON ตรงกับต้นฉบับ) ตรวจด้วย ajv ถ้าติดตั้ง (`npm i -D ajv ajv-formats`) มิฉะนั้นใช้ตัวตรวจในตัว
  ที่ครอบคลุมทุก keyword ที่สอง schema ใช้ (ผลตรงกับ ajv ในข้อมูลชุดนี้)
- `lib/epcb.js` เข้ารหัส SGTIN-96 เป็น `eh…`/`ex…` ตาม GS1 Digital Link URI: Compression Technical Standard
  for EPC binary strings 1.0.0 และตรวจตัวเองกับตัวอย่างในมาตรฐาน §4.2 ก่อนใช้ทุกครั้ง
  แยกจากตัวถอดรหัสของต้นแบบ เพื่อไม่ให้ทดสอบตัวถอดรหัสกับตัวเอง

## ข้อควรรู้เกี่ยวกับเกณฑ์

- N-12 ไม่นับลิงก์ปริยายระดับ GTIN เพราะลิงก์ปริยายของระดับรุ่นการผลิตแทนที่ได้ (ต้องมีลิงก์ปริยายเดียว, RS-31)
- N-13, N-21, N-17: มาตรฐานเปิดให้ตัดสินใจได้ ผลไม่ผ่านของ N-13/N-17 อาจอธิบายด้วย ADR ได้ ส่วน N-21 ยอมรับทั้งรองรับและตอบ 400
- N-22 ผ่านเมื่อรูปสั้นกับรูป 14 หลักได้ผลเดียวกัน ถ้าไม่มี GTIN-8/12 ในช่วงที่ระบบให้บริการ ทั้งคู่จะเป็น 404 ซึ่งยังถือว่าสอดคล้อง
- N-15, N-16 สร้างข้อมูลชั่วคราวที่ INGEST_GTIN และลบทิ้งทันทีถ้าระบบรับไว้
