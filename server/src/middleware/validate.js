export function validate(schema, location = "body") {
  return (request, response, next) => {
    const parsed = schema.safeParse(request[location]);
    if (!parsed.success) {
      next(parsed.error);
      return;
    }
    request.validated ??= {};
    request.validated[location] = parsed.data;
    next();
  };
}
