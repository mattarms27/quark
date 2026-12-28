exports.until = async (description, condition) => {
  const end = performance.now() + 10000;
  while (!(await condition())) {
    if (performance.now() > end) throw new Error(`Timed out: ${description}`);
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
};
