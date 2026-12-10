const families = [
  [/claude|anthropic/i,'claude-color'], [/openai|gpt-/i,'openai'], [/google|gemini|gemma/i,'gemini-color'],
  [/deepseek/i,'deepseek-color'], [/qwen|alibaba/i,'qwen-color'], [/moonshot|kimi/i,'kimi-color'],
  [/z\.ai|glm/i,'zai'], [/minimax/i,'minimax-color'], [/mistral/i,'mistral-color'], [/nvidia|nemotron/i,'nvidia-color'],
  [/reflection/i,'reflection-color'], [/thinking machines|inkling/i,'thinkingmachines.png'], [/grok|\bxai\b/i,'grok'],
  [/meta|llama/i,'meta-color'], [/amazon|nova/i,'aws-color'], [/xiaomi|mimo/i,'xiaomimimo'], [/tencent|hunyuan/i,'hunyuan-color'],
  [/upstage|solar/i,'upstage-color'], [/stepfun|step-/i,'stepfun-color'], [/inclusionai|ling /i,'antgroup-color'], [/baidu|ernie/i,'baidu-color'],
];
export default function ModelLogo({name='', vendor=''}) {
  const entry = families.find(([pattern]) => pattern.test(`${vendor} ${name}`));
  if (!entry) return <i className="model-mark" aria-hidden="true">{(vendor || name).slice(0,2).toUpperCase()}</i>;
  const file = entry[1];
  return <img className="model-mark" alt="" width="28" height="28" src={`/model-logos/${file.includes('.') ? file : `${file}.svg`}`}/>;
}
