/**
 * Standardized Response Utility for Zydus Gate Pass API Services
 */
export const response = {
  success: (res, message = 'Success', data = null, extraProps = {}) => {
    return res.status(200).json({
      success: true,
      message,
      ...(data !== null && { data }),
      ...extraProps
    });
  },

  created: (res, message = 'Resource created successfully', data = null) => {
    return res.status(201).json({
      success: true,
      message,
      ...(data !== null && { data })
    });
  },

  badRequest: (res, message = 'Bad request') => {
    return res.status(400).json({
      success: false,
      message,
      data: null
    });
  },

  unauthorized: (res, message = 'Unauthorized access') => {
    return res.status(401).json({
      success: false,
      message,
      data: null
    });
  },

  forbidden: (res, message = 'Access forbidden') => {
    return res.status(403).json({
      success: false,
      message,
      data: null
    });
  },

  notFound: (res, message = 'Resource not found') => {
    return res.status(404).json({
      success: false,
      message,
      data: null
    });
  },

  serverError: (res, message = 'Internal server error', error = null) => {
    if (error) console.error('Server Error Detail:', error);
    return res.status(500).json({
      success: false,
      message,
      data: null
    });
  }
};

export default response;
