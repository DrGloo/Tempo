// AES-CBC and AES-ECB for office decryption. @noble/ciphers is not installed in this tree.
const BLOCK = 16;

function mul(left: number, right: number) {
  let result = 0;
  let a = left;
  let b = right;
  for (let bit = 0; bit < 8; bit++) {
    if (b & 1) result ^= a;
    const carry = a & 0x80;
    a = (a << 1) & 0xff;
    if (carry) a ^= 0x1b;
    b >>= 1;
  }
  return result;
}

function rotl8(value: number, shift: number) {
  return ((value << shift) | (value >>> (8 - shift))) & 0xff;
}

function gfPow(base: number, exponent: number) {
  let result = 1;
  let value = base;
  let exp = exponent;
  while (exp > 0) {
    if (exp & 1) result = mul(result, value);
    value = mul(value, value);
    exp >>>= 1;
  }
  return result;
}

function aesTables() {
  const sbox = new Uint8Array(256);
  const inv = new Uint8Array(256);
  for (let byte = 0; byte < 256; byte++) {
    const inverse = byte === 0 ? 0 : gfPow(byte, 254);
    const mapped =
      inverse ^
      rotl8(inverse, 1) ^
      rotl8(inverse, 2) ^
      rotl8(inverse, 3) ^
      rotl8(inverse, 4) ^
      0x63;
    sbox[byte] = mapped;
    inv[mapped] = byte;
  }
  return { sbox, inv };
}

const { sbox, inv } = aesTables();

function xtime(value: number) {
  return ((value << 1) ^ ((value & 0x80) !== 0 ? 0x1b : 0)) & 0xff;
}

function expandKey(key: Uint8Array) {
  const wordCount = key.length / 4;
  if (wordCount !== 4 && wordCount !== 6 && wordCount !== 8) {
    throw new Error("AES key must be 16, 24, or 32 bytes.");
  }
  const rounds = wordCount + 6;
  const schedule = new Uint8Array(BLOCK * (rounds + 1));
  schedule.set(key);
  let written = key.length;
  let rcon = 1;
  while (written < schedule.length) {
    let b0 = schedule[written - 4]!;
    let b1 = schedule[written - 3]!;
    let b2 = schedule[written - 2]!;
    let b3 = schedule[written - 1]!;
    if (written % key.length === 0) {
      const rotated = sbox[b1]! ^ rcon;
      b1 = sbox[b2]!;
      b2 = sbox[b3]!;
      b3 = sbox[b0]!;
      b0 = rotated;
      rcon = xtime(rcon);
    } else if (wordCount > 6 && written % key.length === 16) {
      b0 = sbox[b0]!;
      b1 = sbox[b1]!;
      b2 = sbox[b2]!;
      b3 = sbox[b3]!;
    }
    const previous = written - key.length;
    schedule[written] = schedule[previous]! ^ b0;
    schedule[written + 1] = schedule[previous + 1]! ^ b1;
    schedule[written + 2] = schedule[previous + 2]! ^ b2;
    schedule[written + 3] = schedule[previous + 3]! ^ b3;
    written += 4;
  }
  return schedule;
}

function addRoundKey(state: Uint8Array, schedule: Uint8Array, offset: number) {
  for (let index = 0; index < BLOCK; index++) state[index]! ^= schedule[offset + index]!;
}

function invShiftRows(state: Uint8Array) {
  const row1 = state[13]!;
  state[13] = state[9]!;
  state[9] = state[5]!;
  state[5] = state[1]!;
  state[1] = row1;
  const row2a = state[2]!;
  const row2b = state[6]!;
  state[2] = state[10]!;
  state[6] = state[14]!;
  state[10] = row2a;
  state[14] = row2b;
  const row3 = state[3]!;
  state[3] = state[7]!;
  state[7] = state[11]!;
  state[11] = state[15]!;
  state[15] = row3;
}

function invSubBytes(state: Uint8Array) {
  for (let index = 0; index < BLOCK; index++) state[index] = inv[state[index]!]!;
}

function invMixColumns(state: Uint8Array) {
  for (let column = 0; column < 4; column++) {
    const index = column * 4;
    const a0 = state[index]!;
    const a1 = state[index + 1]!;
    const a2 = state[index + 2]!;
    const a3 = state[index + 3]!;
    state[index] = mul(a0, 0x0e) ^ mul(a1, 0x0b) ^ mul(a2, 0x0d) ^ mul(a3, 0x09);
    state[index + 1] = mul(a0, 0x09) ^ mul(a1, 0x0e) ^ mul(a2, 0x0b) ^ mul(a3, 0x0d);
    state[index + 2] = mul(a0, 0x0d) ^ mul(a1, 0x09) ^ mul(a2, 0x0e) ^ mul(a3, 0x0b);
    state[index + 3] = mul(a0, 0x0b) ^ mul(a1, 0x0d) ^ mul(a2, 0x09) ^ mul(a3, 0x0e);
  }
}

function decryptBlock(
  schedule: Uint8Array,
  input: Uint8Array,
  inputOffset: number,
  output: Uint8Array,
  outputOffset: number,
) {
  const rounds = schedule.length / BLOCK - 1;
  const state = new Uint8Array(BLOCK);
  for (let index = 0; index < BLOCK; index++) state[index] = input[inputOffset + index]!;
  addRoundKey(state, schedule, rounds * BLOCK);
  for (let round = rounds - 1; round >= 1; round--) {
    invShiftRows(state);
    invSubBytes(state);
    addRoundKey(state, schedule, round * BLOCK);
    invMixColumns(state);
  }
  invShiftRows(state);
  invSubBytes(state);
  addRoundKey(state, schedule, 0);
  output.set(state, outputOffset);
}

function outputBuffer(data: Uint8Array, destination: Uint8Array | undefined) {
  if (data.length === 0 || data.length % BLOCK !== 0) {
    throw new Error("AES input must be a positive multiple of 16 bytes.");
  }
  if (destination && destination.length < data.length) {
    throw new Error("AES output buffer is shorter than the input.");
  }
  return destination ?? new Uint8Array(data.length);
}

function decryptBlocks(
  key: Uint8Array,
  iv: Uint8Array | null,
  data: Uint8Array,
  destination: Uint8Array | undefined,
) {
  if (iv && iv.length !== BLOCK) throw new Error("AES-CBC IV must be 16 bytes.");
  const output = outputBuffer(data, destination);
  const schedule = expandKey(key);
  let previous = iv;
  for (let offset = 0; offset < data.length; offset += BLOCK) {
    decryptBlock(schedule, data, offset, output, offset);
    if (previous) {
      for (let index = 0; index < BLOCK; index++) output[offset + index]! ^= previous[index]!;
      previous = data.subarray(offset, offset + BLOCK);
    }
  }
  return output;
}

type BlockOptions = { readonly disablePadding?: boolean };

function requireRawBlocks(options: BlockOptions | undefined) {
  if (options?.disablePadding !== true) {
    throw new Error("AES padding is not used by office decryption.");
  }
}

export function cbc(key: Uint8Array, iv: Uint8Array, options?: BlockOptions) {
  requireRawBlocks(options);
  return {
    decrypt(data: Uint8Array, destination?: Uint8Array) {
      return decryptBlocks(key, iv, data, destination);
    },
  };
}

export function ecb(key: Uint8Array, options?: BlockOptions) {
  requireRawBlocks(options);
  return {
    decrypt(data: Uint8Array, destination?: Uint8Array) {
      return decryptBlocks(key, null, data, destination);
    },
  };
}
