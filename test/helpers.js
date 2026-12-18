import { deflateSync } from 'node:zlib'

function crc32(buffer) {
  let crc = 0xffffffff
  for (const byte of buffer) {
    crc ^= byte
    for (let i = 0; i < 8; i++) {
      crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1))
    }
  }
  return (crc ^ 0xffffffff) >>> 0
}

function chunk(type, data) {
  const length = Buffer.alloc(4)
  length.writeUInt32BE(data.length)
  const typeBuffer = Buffer.from(type, 'ascii')
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuffer, data])))
  return Buffer.concat([length, typeBuffer, data, crc])
}

export function makePng(width, height, rgba = [40, 120, 230, 255]) {
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(width, 0)
  ihdr.writeUInt32BE(height, 4)
  ihdr[8] = 8
  ihdr[9] = 6
  ihdr[10] = 0
  ihdr[11] = 0
  ihdr[12] = 0
  const rowLength = width * 4 + 1
  const raw = Buffer.alloc(rowLength * height)
  for (let y = 0; y < height; y++) {
    raw[y * rowLength] = 0
    for (let x = 0; x < width; x++) {
      const offset = y * rowLength + 1 + x * 4
      raw[offset] = rgba[0]
      raw[offset + 1] = rgba[1]
      raw[offset + 2] = rgba[2]
      raw[offset + 3] = rgba[3]
    }
  }
  return Buffer.concat([
    signature,
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

export function dataUrlPng(buffer) {
  return 'data:image/png;base64,' + buffer.toString('base64')
}

export function makeMockContext() {
  const credentialState = { record: null }
  return {
    credentials: {
      async readRecord() { return credentialState.record },
      async modifyRecord(_key, mutate) {
        credentialState.record = await mutate(credentialState.record)
        return credentialState.record
      },
      async deleteRecord() { credentialState.record = null },
    },
    attachments: {
      async saveImage(input) {
        return {
          attachmentId: 'att-' + Math.random().toString(36).slice(2),
          mediaType: input.mediaType,
          bytes: input.data.length,
          width: 16,
          height: 16,
          name: input.name,
        }
      },
    },
  }
}
