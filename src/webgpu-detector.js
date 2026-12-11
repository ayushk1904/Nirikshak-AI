import { letterboxGeometry, decodeDetections } from './browser-detections.js';

// Resize, letterbox, normalize and pack RGB directly into the model's GPU input.
export const preprocessingShader = `
struct Settings { inputW:u32, inputH:u32, sourceW:u32, sourceH:u32, resizedW:u32, resizedH:u32, left:u32, top:u32, batchOffset:u32, pad0:u32, pad1:u32, pad2:u32 };
@group(0) @binding(0) var source: texture_2d<f32>;
@group(0) @binding(1) var<storage, read_write> output: array<f32>;
@group(0) @binding(2) var<uniform> settings: Settings;
@compute @workgroup_size(16,16)
fn main(@builtin(global_invocation_id) id:vec3<u32>) {
  let x=id.x; let y=id.y;
  if (x>=settings.inputW || y>=settings.inputH) { return; }
  var color=vec3<f32>(114.0/255.0);
  if(x>=settings.left && y>=settings.top && x<settings.left+settings.resizedW && y<settings.top+settings.resizedH) {
    let p=(vec2<f32>(f32(x-settings.left),f32(y-settings.top))+0.5)*vec2<f32>(f32(settings.sourceW)/f32(settings.resizedW),f32(settings.sourceH)/f32(settings.resizedH))-0.5;
    let lo=vec2<i32>(floor(p)); let hi=vec2<i32>(i32(settings.sourceW)-1,i32(settings.sourceH)-1);
    let t=fract(p);
    let a=textureLoad(source,clamp(lo,vec2<i32>(0),hi),0).rgb;
    let b=textureLoad(source,clamp(lo+vec2<i32>(1,0),vec2<i32>(0),hi),0).rgb;
    let c=textureLoad(source,clamp(lo+vec2<i32>(0,1),vec2<i32>(0),hi),0).rgb;
    let d=textureLoad(source,clamp(lo+vec2<i32>(1,1),vec2<i32>(0),hi),0).rgb;
    color=mix(mix(a,b,t.x),mix(c,d,t.x),t.y);
  }
  let i=settings.batchOffset+y*settings.inputW+x; let plane=settings.inputW*settings.inputH;
  output[i]=color.r; output[i+plane]=color.g; output[i+2*plane]=color.b;
}`;

export async function createWebGpuDetector(ort, modelBytes, modelInfo, { adapter, width, height }) {
  ort.env.wasm.numThreads = 1;
  ort.env.webgpu.adapter = adapter;
  const batchSize = modelInfo.shape[0];
  const [inputHeight, inputWidth] = modelInfo.shape.slice(2);
  // Graph capture replayed stale inputs for this dynamic model in changing-frame
  // tests. Keep it disabled: repeated copies of one frame cannot catch that bug.
  const session = await ort.InferenceSession.create(modelBytes, { executionProviders: ['webgpu'], enableGraphCapture: false, graphOptimizationLevel: 'all',
    freeDimensionOverrides: { batch: batchSize, height: inputHeight, width: inputWidth } });
  const device = ort.env.webgpu.device;
  const geometry = letterboxGeometry(width, height, inputWidth, inputHeight);
  const anchors = modelInfo.outputShape[2], outputElements = (modelInfo.classes.length + 4) * anchors, outputBytes = batchSize * outputElements * 4;
  const inputBuffer = device.createBuffer({ size: batchSize * 3 * inputHeight * inputWidth * 4, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
  const outputBuffer = device.createBuffer({ size: outputBytes, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST });
  const staging = device.createBuffer({ size: outputBytes, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
  const settingsBuffer = device.createBuffer({ size: 48, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  const texture = device.createTexture({ size: [width, height], format: 'rgba8unorm', usage: GPUTextureUsage.COPY_DST | GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.RENDER_ATTACHMENT });
  const pipeline = await device.createComputePipelineAsync({ layout: 'auto', compute: { module: device.createShaderModule({ code: preprocessingShader }), entryPoint: 'main' } });
  const bindGroup = device.createBindGroup({ layout: pipeline.getBindGroupLayout(0), entries: [
    { binding: 0, resource: texture.createView() }, { binding: 1, resource: { buffer: inputBuffer } }, { binding: 2, resource: { buffer: settingsBuffer } },
  ] });
  const inputTensor = ort.Tensor.fromGpuBuffer(inputBuffer, { dataType: 'float32', dims: modelInfo.shape });
  const outputTensor = ort.Tensor.fromGpuBuffer(outputBuffer, { dataType: 'float32', dims: modelInfo.outputShape });
  const feeds = { [session.inputNames[0]]: inputTensor }, fetches = { [session.outputNames[0]]: outputTensor };
  let lost = false;
  device.lost.then(() => { lost = true; });
  const engine = {
    batchSize,
    stage(source, index = 0, { rgba } = {}) {
      if (lost) throw new Error('The device GPU was lost. Retry or select cloud analysis.');
      if (!Number.isInteger(index) || index < 0 || index >= batchSize) throw new Error('Invalid inference batch position.');
      device.queue.writeBuffer(settingsBuffer, 0, new Uint32Array([inputWidth, inputHeight, width, height, geometry.resizedWidth, geometry.resizedHeight, geometry.left, geometry.top, index * 3 * inputHeight * inputWidth, 0, 0, 0]));
      if (rgba) device.queue.writeTexture({ texture }, rgba, { bytesPerRow: width * 4 }, [width, height]);
      else device.queue.copyExternalImageToTexture({ source }, { texture }, [width, height]);
      const preprocess = device.createCommandEncoder();
      const pass = preprocess.beginComputePass(); pass.setPipeline(pipeline); pass.setBindGroup(0, bindGroup); pass.dispatchWorkgroups(Math.ceil(inputWidth / 16), Math.ceil(inputHeight / 16)); pass.end();
      device.queue.submit([preprocess.finish()]);
    },
    async run(count = batchSize) {
      if (!Number.isInteger(count) || count < 1 || count > batchSize) throw new Error('Invalid inference batch size.');
      await session.run(feeds, fetches);
      const readback = device.createCommandEncoder(); readback.copyBufferToBuffer(outputBuffer, 0, staging, 0, outputBytes); device.queue.submit([readback.finish()]);
      await staging.mapAsync(GPUMapMode.READ);
      try {
        const values = new Float32Array(staging.getMappedRange());
        return Array.from({ length: count }, (_, index) => decodeDetections(values.subarray(index * outputElements, (index + 1) * outputElements), anchors, modelInfo.classes, geometry, width, height));
      }
      finally { staging.unmap(); }
    },
    async detect(source, options) { engine.stage(source, 0, options); return (await engine.run(1))[0]; },
    async close() { await session.release(); inputTensor.dispose(); outputTensor.dispose(); for (const buffer of [inputBuffer, outputBuffer, staging, settingsBuffer]) buffer.destroy(); texture.destroy(); },
  };
  return engine;
}
