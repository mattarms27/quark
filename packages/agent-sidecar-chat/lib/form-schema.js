// Turn the schema of a form into questions with options, and the answers back into
// the content of the form.
//
// A question can have a field next to it for an answer that is not an option, which
// has the same name with `_custom` at the end.

exports.getQuestions = ({ properties = {} } = {}) =>
  Object.entries(properties)
    .filter(([key]) => !isCustom(key, properties))
    .map(([key, schema]) => {
      const items = schema.type === 'array' ? schema.items || {} : schema;
      return {
        key,
        type: schema.type,
        question: schema.description || schema.title || key,
        multiSelect: schema.type === 'array',
        options: getOptions(items),
        customKey: properties[`${key}_custom`] ? `${key}_custom` : null,
      };
    });

exports.getContent = (questions, answers) => {
  const content = {};
  questions.forEach(({ key, type, options, customKey, multiSelect }, index) => {
    const { selected, other } = answers[index];
    const values = selected.map(
      (label) => options.find((option) => option.label === label).value,
    );
    if (multiSelect) {
      content[key] = other && !customKey ? [...values, other] : values;
    } else if (values.length > 0) {
      content[key] = values[0];
    } else if (other && !customKey) {
      content[key] = /^(number|integer)$/.test(type) ? Number(other) : other;
    }
    if (other && customKey) content[customKey] = other;
  });
  return content;
};

function getOptions({ type, oneOf, anyOf, enum: values }) {
  if (type === 'boolean') {
    return [
      { label: 'Yes', value: true },
      { label: 'No', value: false },
    ];
  }
  if (values) return values.map((value) => ({ label: String(value), value }));
  return (oneOf || anyOf || []).map((option) => ({
    label: option.title || String(option.const),
    description: option.description,
    value: option.const,
  }));
}

function isCustom(key, properties) {
  return key.endsWith('_custom') && key.slice(0, -7) in properties;
}
