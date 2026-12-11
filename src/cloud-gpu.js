// This must run in the visitor's browser: the Gradio client forwards the
// Hugging Face iframe authentication needed to allocate that visitor's quota.
export async function submitCloudAnalysis(jobId, onSubmission) {
  const { Client } = await import('https://cdn.jsdelivr.net/npm/@gradio/client@2.9.0/dist/index.min.js');
  const client = await Client.connect(location.origin, { events: ['status', 'data'] });
  const submission = client.submit('/analyze', { job_id: jobId });
  onSubmission(submission);
  for await (const event of submission) {
    if (event.type === 'status' && event.stage === 'error') {
      throw new Error(event.message || 'The cloud GPU request failed. Please check your Hugging Face quota and retry.');
    }
  }
}
