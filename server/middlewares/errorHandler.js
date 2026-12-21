import { HttpError } from "../utils/http.js";

// eslint-disable-next-line no-unused-vars
const errorHandler = (err, req, res, next) => {
  if (err instanceof HttpError) {
    return res.status(err.status).json({ success: false, message: err.message });
  }
  if (err?.type === "entity.parse.failed") {
    return res.status(400).json({ success: false, message: "Invalid JSON body." });
  }
  if (err?.code === "P2002") {
    return res.status(409).json({ success: false, message: "That already exists." });
  }
  console.error(err);
  return res.status(500).json({ success: false, message: "Something went wrong on the server." });
};

export default errorHandler;
