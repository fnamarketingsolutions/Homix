import { Router } from "express";
import { API_PREFIX, successResponse } from "@homix/shared";
import { getDatabaseStatus } from "../config/database.js";

const healthRouter = Router();

healthRouter.get(`${API_PREFIX}/health`, (request, response) => {
  response.status(200).json(
    successResponse({
      application: "ok",
      database: getDatabaseStatus(),
      timestamp: new Date().toISOString(),
    }),
  );
});

export default healthRouter;
